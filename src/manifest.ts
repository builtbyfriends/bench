import { createHash } from "node:crypto"
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, extname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseSync } from "oxc-parser"
import type {
  CallExpression,
  Declaration,
  Expression,
  ObjectExpression,
  ParamPattern,
  PropertyKey,
  TSSignature,
  TSType
} from "oxc-parser"
import { z } from "zod"

export type ComponentPropDoc = {
  name: string
  type: string
  required: boolean
}

export type StoryEntry = {
  id: string
  exportName: string
  name: string
  title: string
  filePath: string
  line: number
  tags: ReadonlyArray<string>
}

export type ComponentEntry = {
  name: string
  title: string
  storyFile: string
  componentFile?: string | undefined
  props: ReadonlyArray<ComponentPropDoc>
  stories: ReadonlyArray<StoryEntry>
}

export type TokenSummary = {
  path: string
  topLevelKeys: ReadonlyArray<string>
  rawJson: string
}

export type ComponentManifest = {
  generatedAt: string
  rootDir: string
  components: ReadonlyArray<ComponentEntry>
  stories: ReadonlyArray<StoryEntry>
  tokens?: TokenSummary | undefined
}

export type ScanOptions = {
  rootDir: string
  storyGlobs?: ReadonlyArray<string> | undefined
  tokensManifest?: string | undefined
}

const tokenObjectSchema = z.object({}).passthrough()

export function slugify(input: string): string {
  return input
    .trim()
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/[^a-zA-Z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .toLowerCase()
}

export function storyDisplayName(exportName: string): string {
  return exportName
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .trim()
}

export function makeStoryId(title: string, exportName: string): string {
  return `${slugify(title)}--${slugify(exportName)}`
}

function inferTitleFromPath(rootDir: string, filePath: string): string {
  const rel = relative(rootDir, filePath)
    .replaceAll("\\", "/")
    .replace(/\.stories\.[jt]sx?$/, "")
    .replace(/^src\//, "")
  return rel
    .split("/")
    .map((segment) => segment.replace(/^\d+[-_]/, ""))
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join("/")
}

function walkFiles(dir: string, out: Array<string>): void {
  if (!existsSync(dir)) {
    return
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) {
      continue
    }
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, out)
    } else if (/\.stories\.[jt]sx?$/.test(entry.name)) {
      out.push(full)
    }
  }
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`)
    .replaceAll("**/", "(?:.*/)?")
    .replaceAll("**", ".*")
    .replaceAll("*", "[^/]*")
  return new RegExp(`^${escaped}$`)
}

function findStoryFiles(rootDir: string, storyGlobs?: ReadonlyArray<string>): Array<string> {
  const all: Array<string> = []
  walkFiles(rootDir, all)
  if (!storyGlobs || storyGlobs.length === 0) {
    return all.toSorted()
  }
  const matchers = storyGlobs.map((glob) => globToRegExp(glob.replace(/^\.\//, "")))
  return all
    .filter((filePath) => {
      const rel = relative(rootDir, filePath).replaceAll("\\", "/")
      return matchers.some((matcher) => matcher.test(rel))
    })
    .toSorted()
}

function lineNumberAt(source: string, offset: number): number {
  let line = 1
  for (let index = 0; index < offset && index < source.length; index += 1) {
    if (source.charCodeAt(index) === 10) {
      line += 1
    }
  }
  return line
}

function readStringLiteral(node: Expression | PropertyKey | null | undefined): string | undefined {
  if (!node) {
    return undefined
  }
  if (node.type === "Literal") {
    const parsed = z.string().safeParse(node.value)
    return parsed.success ? parsed.data : undefined
  }
  if (node.type === "TemplateLiteral" && node.quasis.length === 1 && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? undefined
  }
  return undefined
}

function readStringArray(node: Expression | null | undefined): Array<string> {
  if (!node || node.type !== "ArrayExpression") {
    return []
  }
  const result: Array<string> = []
  for (const element of node.elements) {
    if (!element || element.type === "SpreadElement") {
      continue
    }
    const text = readStringLiteral(element)
    if (text) {
      result.push(text)
    }
  }
  return result
}

function getPropertyValue(objectNode: ObjectExpression, propName: string): Expression | undefined {
  for (const prop of objectNode.properties) {
    if (prop.type !== "Property") {
      continue
    }
    const keyName = prop.key.type === "Identifier" ? prop.key.name : readStringLiteral(prop.key)
    if (keyName === propName) {
      return prop.value
    }
  }
  return undefined
}

function unwrapExpression(node: Expression | null | undefined): Expression | undefined {
  if (!node) {
    return undefined
  }
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "ParenthesizedExpression"
  ) {
    return unwrapExpression(node.expression)
  }
  return node
}

function getCalleeMethodName(callNode: CallExpression): string | undefined {
  if (callNode.callee.type !== "MemberExpression") {
    return undefined
  }
  if (callNode.callee.property.type === "Identifier") {
    return callNode.callee.property.name
  }
  return undefined
}

function resolveImportFile(storyFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) {
    return undefined
  }
  const base = resolve(dirname(storyFile), specifier)
  const candidates = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    join(base, "index.tsx"),
    join(base, "index.ts")
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  }
  return undefined
}

type AliasEntry = {
  source: string
  typeNode: TSType
}

function isSimpleLiteralOrPrimitive(
  typeNode: TSType,
  aliases: ReadonlyMap<string, AliasEntry>,
  seen: Set<string>
): boolean {
  if (
    typeNode.type === "TSLiteralType" ||
    typeNode.type === "TSStringKeyword" ||
    typeNode.type === "TSNumberKeyword" ||
    typeNode.type === "TSBooleanKeyword"
  ) {
    return true
  }
  if (typeNode.type === "TSParenthesizedType") {
    return isSimpleLiteralOrPrimitive(typeNode.typeAnnotation, aliases, seen)
  }
  if (typeNode.type === "TSUnionType") {
    return typeNode.types.every((branch) => isSimpleLiteralOrPrimitive(branch, aliases, seen))
  }
  if (
    typeNode.type === "TSTypeReference" &&
    typeNode.typeName.type === "Identifier" &&
    !typeNode.typeArguments
  ) {
    const name = typeNode.typeName.name
    const target = aliases.get(name)
    if (!target || seen.has(name)) {
      return false
    }
    seen.add(name)
    return isSimpleLiteralOrPrimitive(target.typeNode, aliases, seen)
  }
  return false
}

function formatPropType(
  source: string,
  typeNode: TSType,
  aliases: ReadonlyMap<string, AliasEntry>,
  seen: Set<string> = new Set()
): string {
  if (typeNode.type === "TSParenthesizedType") {
    return formatPropType(source, typeNode.typeAnnotation, aliases, seen)
  }
  if (
    typeNode.type === "TSTypeReference" &&
    typeNode.typeName.type === "Identifier" &&
    !typeNode.typeArguments
  ) {
    const name = typeNode.typeName.name
    const target = aliases.get(name)
    if (
      target &&
      !seen.has(name) &&
      isSimpleLiteralOrPrimitive(target.typeNode, aliases, new Set([...seen, name]))
    ) {
      const nextSeen = new Set(seen)
      nextSeen.add(name)
      return formatPropType(target.source, target.typeNode, aliases, nextSeen)
    }
  }
  if (typeNode.type === "TSUnionType") {
    return typeNode.types.map((branch) => formatPropType(source, branch, aliases, seen)).join(" | ")
  }
  return source.slice(typeNode.start, typeNode.end).trim()
}

function collectLocalAliases(
  filePath: string,
  source: string,
  body: ReturnType<typeof parseSync>["program"]["body"]
): Map<string, AliasEntry> {
  const aliases = new Map<string, AliasEntry>()
  for (const stmt of body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
    if (decl?.type === "TSTypeAliasDeclaration") {
      aliases.set(decl.id.name, { source, typeNode: decl.typeAnnotation })
    }
  }
  const dir = dirname(filePath)
  for (const stmt of body) {
    if (stmt.type !== "ImportDeclaration") {
      continue
    }
    const spec = stmt.source.value
    if (!spec.startsWith(".")) {
      continue
    }
    const candidates = [
      resolve(dir, spec),
      resolve(dir, `${spec}.ts`),
      resolve(dir, `${spec}.tsx`),
      resolve(dir, spec.replace(/\.js$/, ".ts")),
      resolve(dir, spec.replace(/\.js$/, ".tsx"))
    ]
    const importedFile = candidates.find((candidate) => existsSync(candidate))
    if (!importedFile) {
      continue
    }
    const importedSource = readFileSync(importedFile, "utf8")
    const importedParsed = parseSync(importedFile, importedSource)
    const exported = new Map<string, AliasEntry>()
    for (const impStmt of importedParsed.program.body) {
      if (
        impStmt.type === "ExportNamedDeclaration" &&
        impStmt.declaration?.type === "TSTypeAliasDeclaration"
      ) {
        exported.set(impStmt.declaration.id.name, {
          source: importedSource,
          typeNode: impStmt.declaration.typeAnnotation
        })
      }
    }
    for (const specifier of stmt.specifiers) {
      if (specifier.type !== "ImportSpecifier") {
        continue
      }
      const importedName =
        specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value
      const entry = exported.get(importedName)
      if (entry && !aliases.has(specifier.local.name)) {
        aliases.set(specifier.local.name, entry)
      }
    }
  }
  return aliases
}

function extractPropsFromTypeMembers(
  source: string,
  members: ReadonlyArray<TSSignature>,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> {
  const props: Array<ComponentPropDoc> = []
  for (const member of members) {
    if (member.type !== "TSPropertySignature") {
      continue
    }
    const name = member.key.type === "Identifier" ? member.key.name : readStringLiteral(member.key)
    if (!name) {
      continue
    }
    const inner = member.typeAnnotation?.typeAnnotation
    const typeText = inner ? formatPropType(source, inner, aliases) : "unknown"
    props.push({
      name,
      type: typeText,
      required: !member.optional
    })
  }
  return props
}

function extractPropsFromTsType(
  source: string,
  typeNode: TSType | null | undefined,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> {
  if (!typeNode) {
    return []
  }
  if (typeNode.type === "TSTypeLiteral") {
    return extractPropsFromTypeMembers(source, typeNode.members, aliases)
  }
  if (typeNode.type === "TSIntersectionType") {
    const combined: Array<ComponentPropDoc> = []
    for (const branch of typeNode.types) {
      combined.push(...extractPropsFromTsType(source, branch, aliases))
    }
    return combined
  }
  if (typeNode.type === "TSParenthesizedType") {
    return extractPropsFromTsType(source, typeNode.typeAnnotation, aliases)
  }
  return []
}

function extractDeclarationProps(
  source: string,
  decl: Declaration,
  targetNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> | null {
  if (decl.type === "TSInterfaceDeclaration" && targetNames.has(decl.id.name)) {
    return extractPropsFromTypeMembers(source, decl.body.body, aliases)
  }
  if (decl.type === "TSTypeAliasDeclaration" && targetNames.has(decl.id.name)) {
    return extractPropsFromTsType(source, decl.typeAnnotation, aliases)
  }
  return null
}

function extractFirstParamProps(
  source: string,
  params: ReadonlyArray<ParamPattern>,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> | null {
  const firstParam = params[0]
  if (!firstParam || !("typeAnnotation" in firstParam)) {
    return null
  }
  const ann = firstParam.typeAnnotation?.typeAnnotation
  return ann ? extractPropsFromTsType(source, ann, aliases) : null
}

function extractInlineParamProps(
  source: string,
  decl: Declaration,
  componentName: string,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> | null {
  if (decl.type === "FunctionDeclaration" && decl.id?.name === componentName) {
    return extractFirstParamProps(source, decl.params, aliases)
  }
  if (decl.type !== "VariableDeclaration") {
    return null
  }
  for (const item of decl.declarations) {
    if (item.id.type !== "Identifier" || item.id.name !== componentName) {
      continue
    }
    const init = unwrapExpression(item.init)
    if (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression") {
      return extractFirstParamProps(source, init.params, aliases)
    }
  }
  return null
}

function findNamedProps(
  source: string,
  body: ReturnType<typeof parseSync>["program"]["body"],
  targetNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, AliasEntry>
): Array<ComponentPropDoc> | null {
  for (const stmt of body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
    if (decl && (decl.type === "TSInterfaceDeclaration" || decl.type === "TSTypeAliasDeclaration")) {
      const found = extractDeclarationProps(source, decl, targetNames, aliases)
      if (found && found.length > 0) {
        return found
      }
    }
  }
  return null
}

export function extractComponentProps(componentFile: string, componentName: string): Array<ComponentPropDoc> {
  if (!existsSync(componentFile)) {
    return []
  }
  const source = readFileSync(componentFile, "utf8")
  const parsed = parseSync(componentFile, source)
  const aliases = collectLocalAliases(componentFile, source, parsed.program.body)
  const named = findNamedProps(
    source,
    parsed.program.body,
    new Set([`${componentName}Props`, "Props"]),
    aliases
  )
  if (named) {
    return named
  }

  for (const stmt of parsed.program.body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
    if (!decl || (decl.type !== "FunctionDeclaration" && decl.type !== "VariableDeclaration")) {
      continue
    }
    const inline = extractInlineParamProps(source, decl, componentName, aliases)
    if (inline && inline.length > 0) {
      return inline
    }
  }

  return []
}

type ParsedMeta = {
  title?: string
  componentName?: string
  tags: Array<string>
}

type ParsedStoryDecl = {
  exportName: string
  name?: string | undefined
  line: number
  tags: Array<string>
}

function applyMetaObject(metaObj: ObjectExpression, out: ParsedMeta): void {
  const metaTitle = readStringLiteral(getPropertyValue(metaObj, "title"))
  if (metaTitle) {
    out.title = metaTitle
  }
  const compNode = getPropertyValue(metaObj, "component")
  if (compNode?.type === "Identifier") {
    out.componentName = compNode.name
  }
  const tags = readStringArray(getPropertyValue(metaObj, "tags"))
  if (tags.length > 0) {
    out.tags = tags
  }
}

function findMetaObject(expr: Expression | null | undefined, varName?: string): ObjectExpression | null {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped) {
    return null
  }
  if (unwrapped.type === "CallExpression" && getCalleeMethodName(unwrapped) === "meta") {
    const firstArg = unwrapped.arguments[0]
    return firstArg?.type === "ObjectExpression" ? firstArg : null
  }
  if (unwrapped.type === "ObjectExpression" && varName === "meta") {
    return unwrapped
  }
  return null
}

function extractStoryObject(init: Expression | undefined): ObjectExpression | null {
  if (!init) {
    return null
  }
  if (init.type === "CallExpression") {
    const method = getCalleeMethodName(init)
    if (method !== "story" && method !== "extend") {
      return null
    }
    const firstArg = init.arguments[0]
    return firstArg?.type === "ObjectExpression" ? firstArg : null
  }
  if (init.type === "ObjectExpression") {
    return init
  }
  return null
}

function collectStoryDeclarations(
  source: string,
  declarations: ReadonlyArray<{
    id: { type: string; name?: string }
    init: Expression | null
    start: number
  }>,
  out: Array<ParsedStoryDecl>
): void {
  for (const varDecl of declarations) {
    if (varDecl.id.type !== "Identifier" || !varDecl.id.name || varDecl.id.name === "meta") {
      continue
    }
    const init = unwrapExpression(varDecl.init)
    const isCsf4Call =
      init?.type === "CallExpression" &&
      (getCalleeMethodName(init) === "story" || getCalleeMethodName(init) === "extend")
    const isCsf3Object = init?.type === "ObjectExpression" && /^[A-Z]/.test(varDecl.id.name)
    if (!isCsf4Call && !isCsf3Object) {
      continue
    }
    const storyObj = extractStoryObject(init)
    out.push({
      exportName: varDecl.id.name,
      name: storyObj ? readStringLiteral(getPropertyValue(storyObj, "name")) : undefined,
      line: lineNumberAt(source, varDecl.start),
      tags: storyObj ? readStringArray(getPropertyValue(storyObj, "tags")) : []
    })
  }
}

function extractDefaultExportMeta(
  decl: ReturnType<typeof parseSync>["program"]["body"][number]
): ObjectExpression | null {
  if (decl.type !== "ExportDefaultDeclaration") {
    return null
  }
  const inner = decl.declaration
  const unwrapped =
    inner.type === "TSAsExpression" || inner.type === "TSSatisfiesExpression"
      ? unwrapExpression(inner)
      : inner
  if (unwrapped?.type === "ObjectExpression") {
    return unwrapped
  }
  return unwrapped?.type === "CallExpression" ? findMetaObject(unwrapped) : null
}

function inspectStoryStatement(
  stmt: ReturnType<typeof parseSync>["program"]["body"][number],
  source: string,
  importMap: Map<string, string>,
  meta: ParsedMeta,
  storyDeclarations: Array<ParsedStoryDecl>
): void {
  if (stmt.type === "ImportDeclaration") {
    for (const spec of stmt.specifiers) {
      importMap.set(spec.local.name, stmt.source.value)
    }
    return
  }
  if (stmt.type === "VariableDeclaration") {
    for (const decl of stmt.declarations) {
      const varName = decl.id.type === "Identifier" ? decl.id.name : undefined
      const metaObj = findMetaObject(decl.init, varName)
      if (metaObj) {
        applyMetaObject(metaObj, meta)
      }
    }
    return
  }
  const defaultMeta = extractDefaultExportMeta(stmt)
  if (defaultMeta) {
    applyMetaObject(defaultMeta, meta)
    return
  }
  if (stmt.type === "ExportNamedDeclaration" && stmt.declaration?.type === "VariableDeclaration") {
    collectStoryDeclarations(source, stmt.declaration.declarations, storyDeclarations)
  }
}

function parseStoryFile(rootDir: string, filePath: string): ComponentEntry | null {
  const source = readFileSync(filePath, "utf8")
  const parsed = parseSync(filePath, source)

  const importMap = new Map<string, string>()
  const meta: ParsedMeta = { tags: [] }
  const storyDeclarations: Array<ParsedStoryDecl> = []

  for (const stmt of parsed.program.body) {
    inspectStoryStatement(stmt, source, importMap, meta, storyDeclarations)
  }

  if (storyDeclarations.length === 0) {
    return null
  }

  const resolvedTitle = meta.title ?? inferTitleFromPath(rootDir, filePath)
  const relStoryFile = relative(rootDir, filePath).replaceAll("\\", "/")
  const inferredName =
    meta.componentName ??
    basename(filePath, extname(filePath))
      .replace(/\.stories$/, "")
      .replace(/^\d+[-_]/, "")
  const importSpec = meta.componentName ? importMap.get(meta.componentName) : undefined
  const resolvedComponentFile = importSpec ? resolveImportFile(filePath, importSpec) : undefined
  const props = resolvedComponentFile ? extractComponentProps(resolvedComponentFile, inferredName) : []

  const stories: Array<StoryEntry> = storyDeclarations.map((decl) => ({
    id: makeStoryId(resolvedTitle, decl.exportName),
    exportName: decl.exportName,
    name: decl.name ?? storyDisplayName(decl.exportName),
    title: resolvedTitle,
    filePath: relStoryFile,
    line: decl.line,
    tags: [...new Set([...meta.tags, ...decl.tags])]
  }))

  return {
    name: inferredName,
    title: resolvedTitle,
    storyFile: relStoryFile,
    componentFile: resolvedComponentFile
      ? relative(rootDir, resolvedComponentFile).replaceAll("\\", "/")
      : undefined,
    props,
    stories
  }
}

const cachedManifestSchema = z.object({
  fingerprint: z.string(),
  manifest: z.object({
    generatedAt: z.string(),
    rootDir: z.string(),
    components: z.array(
      z.object({
        name: z.string(),
        title: z.string(),
        storyFile: z.string(),
        componentFile: z.string().optional(),
        props: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
        stories: z.array(
          z.object({
            id: z.string(),
            exportName: z.string(),
            name: z.string(),
            title: z.string(),
            filePath: z.string(),
            line: z.number(),
            tags: z.array(z.string())
          })
        )
      })
    ),
    stories: z.array(
      z.object({
        id: z.string(),
        exportName: z.string(),
        name: z.string(),
        title: z.string(),
        filePath: z.string(),
        line: z.number(),
        tags: z.array(z.string())
      })
    ),
    tokens: z
      .object({
        path: z.string(),
        topLevelKeys: z.array(z.string()),
        rawJson: z.string()
      })
      .optional()
  })
})

function computeManifestFingerprint(
  rootDir: string,
  storyFiles: ReadonlyArray<string>,
  storyGlobs?: ReadonlyArray<string>,
  tokensManifest?: string
): string {
  const hash = createHash("sha1")
  hash.update(rootDir)
  if (storyGlobs && storyGlobs.length > 0) {
    hash.update(`\0globs:${storyGlobs.join(",")}\0`)
  }
  const scanner = statSync(fileURLToPath(import.meta.url))
  hash.update(`\0${scanner.mtimeMs}:${scanner.size}\0`)
  for (const filePath of storyFiles) {
    const stat = statSync(filePath)
    hash.update(`${filePath}:${stat.mtimeMs}:${stat.size}\n`)
    const sibling = filePath.replace(/\.stories(\.[jt]sx?)$/, "$1")
    if (sibling !== filePath && existsSync(sibling)) {
      const siblingStat = statSync(sibling)
      hash.update(`${sibling}:${siblingStat.mtimeMs}:${siblingStat.size}\n`)
    }
  }
  if (tokensManifest) {
    const tokenPath = resolve(rootDir, tokensManifest)
    if (existsSync(tokenPath)) {
      const tokenStat = statSync(tokenPath)
      hash.update(`${tokenPath}:${tokenStat.mtimeMs}:${tokenStat.size}\n`)
    }
  }
  return hash.digest("hex")
}

function cachePathFor(rootDir: string): string {
  const key = createHash("sha1").update(rootDir).digest("hex").slice(0, 12)
  return join(tmpdir(), `bench-manifest-${key}.json`)
}

function readCachedManifest(cacheFile: string, fingerprint: string): ComponentManifest | undefined {
  if (!existsSync(cacheFile)) {
    return undefined
  }
  try {
    const parsed = cachedManifestSchema.safeParse(JSON.parse(readFileSync(cacheFile, "utf8")))
    if (parsed.success && parsed.data.fingerprint === fingerprint) {
      return parsed.data.manifest
    }
  } catch (cause: unknown) {
    void cause
  }
  return undefined
}

export function buildManifest(options: ScanOptions): ComponentManifest {
  const rootDir = resolve(options.rootDir)
  const storyFiles = findStoryFiles(rootDir, options.storyGlobs)
  const fingerprint = computeManifestFingerprint(
    rootDir,
    storyFiles,
    options.storyGlobs,
    options.tokensManifest
  )
  const cacheFile = cachePathFor(rootDir)
  const cached = readCachedManifest(cacheFile, fingerprint)
  if (cached) {
    return cached
  }

  const components: Array<ComponentEntry> = []
  const stories: Array<StoryEntry> = []

  for (const filePath of storyFiles) {
    const entry = parseStoryFile(rootDir, filePath)
    if (!entry) {
      continue
    }
    components.push(entry)
    stories.push(...entry.stories)
  }

  const manifest: ComponentManifest = {
    generatedAt: new Date().toISOString(),
    rootDir,
    components,
    stories
  }

  if (options.tokensManifest) {
    const tokenPath = resolve(rootDir, options.tokensManifest)
    if (existsSync(tokenPath)) {
      const rawJson = readFileSync(tokenPath, "utf8")
      try {
        const parsedTokens = tokenObjectSchema.safeParse(JSON.parse(rawJson))
        if (parsedTokens.success) {
          manifest.tokens = {
            path: options.tokensManifest,
            topLevelKeys: Object.keys(parsedTokens.data),
            rawJson
          }
        }
      } catch (cause: unknown) {
        void cause
      }
    }
  }

  const tempFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tempFile, JSON.stringify({ fingerprint, manifest }), "utf8")
    renameSync(tempFile, cacheFile)
  } catch (cause: unknown) {
    void cause
    try {
      if (existsSync(tempFile)) {
        unlinkSync(tempFile)
      }
    } catch {
      // Best-effort cleanup of temp cache file.
    }
  }

  return manifest
}
