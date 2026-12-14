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
import { bunScanGlobSync, fastHash64 } from "./bun-native.ts"
import type {
  CallExpression,
  Declaration,
  Expression,
  FunctionBody,
  JSXAttributeItem,
  JSXChild,
  JSXElement,
  JSXElementName,
  ObjectExpression,
  ParamPattern,
  PropertyKey,
  Statement,
  TSSignature,
  TSType
} from "oxc-parser"

export type ComponentPropDoc = {
  name: string
  type: string
  required: boolean
}

export type ComponentSource = {
  package: string
  label: string
  rootDir: string
}

export type StoryEntry = {
  id: string
  exportName: string
  name: string
  title: string
  filePath: string
  line: number
  tags: ReadonlyArray<string>
  source?: ComponentSource | undefined
}

export type CompositionNode = {
  name: string
  kind?: "component" | "slot" | undefined
  children: ReadonlyArray<CompositionNode>
}

export type ComponentEntry = {
  name: string
  title: string
  storyFile: string
  componentFile?: string | undefined
  props: ReadonlyArray<ComponentPropDoc>
  composition?: ReadonlyArray<CompositionNode> | undefined
  stories: ReadonlyArray<StoryEntry>
  source?: ComponentSource | undefined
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

export type ComposeScanSource = {
  package: string
  label: string
  rootDir: string
  storyGlobs?: ReadonlyArray<string> | undefined
}

export type ScanOptions = {
  rootDir: string
  storyGlobs?: ReadonlyArray<string> | undefined
  tokensManifest?: string | undefined
  compose?: ReadonlyArray<ComposeScanSource> | undefined
}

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
  const globs = storyGlobs && storyGlobs.length > 0 ? storyGlobs : ["**/*.stories.{ts,tsx,js,jsx}"]
  const bunSet = new Set<string>()
  let usedBun = false
  for (const rawGlob of globs) {
    const scanned = bunScanGlobSync(rawGlob.replace(/^\.\//, ""), rootDir)
    if (!scanned) {
      usedBun = false
      break
    }
    usedBun = true
    for (const filePath of scanned) {
      const rel = relative(rootDir, filePath).replaceAll("\\", "/")
      if (rel.split("/").some((seg) => seg === "node_modules" || seg === "dist" || seg.startsWith("."))) {
        continue
      }
      if (/\.stories\.[jt]sx?$/.test(filePath)) {
        bunSet.add(filePath)
      }
    }
  }
  if (usedBun) {
    return [...bunSet].toSorted()
  }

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
    return typeof node.value === "string" ? node.value : undefined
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

function formatJsxName(name: JSXElementName): string {
  if (name.type === "JSXIdentifier") {
    return name.name
  }
  if (name.type === "JSXMemberExpression") {
    const left =
      name.object.type === "JSXIdentifier"
        ? name.object.name
        : name.object.type === "JSXMemberExpression"
          ? formatJsxName(name.object)
          : ""
    return left ? `${left}.${name.property.name}` : name.property.name
  }
  return `${name.namespace.name}:${name.name.name}`
}

function readJsxDataSlot(attributes: ReadonlyArray<JSXAttributeItem>): string | undefined {
  for (const attr of attributes) {
    if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") {
      continue
    }
    if (attr.name.name !== "data-slot") {
      continue
    }
    if (attr.value?.type === "Literal" && typeof attr.value.value === "string") {
      return attr.value.value
    }
    if (attr.value?.type === "JSXExpressionContainer" && attr.value.expression.type !== "JSXEmptyExpression") {
      return readStringLiteral(attr.value.expression)
    }
  }
  return undefined
}

function mergeCompositionSiblings(nodes: ReadonlyArray<CompositionNode>): Array<CompositionNode> {
  const merged: Array<CompositionNode> = []
  const byKey = new Map<string, { index: number; children: Array<CompositionNode> }>()
  for (const node of nodes) {
    const key = `${node.kind ?? "component"}:${node.name}`
    const existing = byKey.get(key)
    if (!existing) {
      const children = mergeCompositionSiblings(node.children)
      byKey.set(key, { index: merged.length, children })
      merged.push({ name: node.name, kind: node.kind, children })
    } else {
      existing.children = mergeCompositionSiblings([...existing.children, ...node.children])
      merged[existing.index] = { name: node.name, kind: node.kind, children: existing.children }
    }
  }
  return merged
}

function compositionContainsName(node: CompositionNode, targetName: string): boolean {
  if (node.name === targetName) {
    return true
  }
  return node.children.some((child) => compositionContainsName(child, targetName))
}

function extractJsxFromElement(
  element: JSXElement,
  localVars: ReadonlyMap<string, ReadonlyArray<CompositionNode>>
): Array<CompositionNode> {
  const childNodes: Array<CompositionNode> = []
  for (const attr of element.openingElement.attributes) {
    if (attr.type !== "JSXAttribute" || attr.value?.type !== "JSXExpressionContainer") {
      continue
    }
    if (attr.value.expression.type === "JSXEmptyExpression") {
      continue
    }
    childNodes.push(...extractJsxFromExpression(attr.value.expression, localVars))
  }
  for (const child of element.children) {
    childNodes.push(...extractJsxFromChild(child, localVars))
  }
  const mergedChildren = mergeCompositionSiblings(childNodes)
  const tagName = formatJsxName(element.openingElement.name)
  if (/^[A-Z]/.test(tagName) || tagName.startsWith("ui-")) {
    return [{ name: tagName, kind: "component", children: mergedChildren }]
  }
  const slotName = readJsxDataSlot(element.openingElement.attributes)
  if (slotName) {
    return [{ name: slotName, kind: "slot", children: mergedChildren }]
  }
  return mergedChildren
}

function extractJsxFromChild(
  child: JSXChild,
  localVars: ReadonlyMap<string, ReadonlyArray<CompositionNode>>
): Array<CompositionNode> {
  if (child.type === "JSXElement") {
    return extractJsxFromElement(child, localVars)
  }
  if (child.type === "JSXFragment") {
    return child.children.flatMap((nested) => extractJsxFromChild(nested, localVars))
  }
  if (child.type === "JSXExpressionContainer" && child.expression.type !== "JSXEmptyExpression") {
    return extractJsxFromExpression(child.expression, localVars)
  }
  return []
}

function extractJsxFromExpression(
  expr: Expression | null | undefined,
  localVars: ReadonlyMap<string, ReadonlyArray<CompositionNode>>
): Array<CompositionNode> {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped) {
    return []
  }
  if (unwrapped.type === "JSXElement") {
    return extractJsxFromElement(unwrapped, localVars)
  }
  if (unwrapped.type === "JSXFragment") {
    return unwrapped.children.flatMap((nested) => extractJsxFromChild(nested, localVars))
  }
  if (unwrapped.type === "Identifier") {
    const bound = localVars.get(unwrapped.name)
    return bound ? [...bound] : []
  }
  if (unwrapped.type === "ConditionalExpression") {
    return [
      ...extractJsxFromExpression(unwrapped.consequent, localVars),
      ...extractJsxFromExpression(unwrapped.alternate, localVars)
    ]
  }
  if (unwrapped.type === "LogicalExpression") {
    return [
      ...extractJsxFromExpression(unwrapped.left, localVars),
      ...extractJsxFromExpression(unwrapped.right, localVars)
    ]
  }
  if (unwrapped.type === "ArrayExpression") {
    const out: Array<CompositionNode> = []
    for (const item of unwrapped.elements) {
      if (item && item.type !== "SpreadElement") {
        out.push(...extractJsxFromExpression(item, localVars))
      }
    }
    return out
  }
  if (unwrapped.type === "ArrowFunctionExpression") {
    return unwrapped.body.type === "BlockStatement"
      ? extractJsxFromStatements(unwrapped.body.body, localVars)
      : extractJsxFromExpression(unwrapped.body, localVars)
  }
  if (unwrapped.type === "FunctionExpression" && unwrapped.body) {
    return extractJsxFromStatements(unwrapped.body.body, localVars)
  }
  if (unwrapped.type === "CallExpression") {
    const out: Array<CompositionNode> = []
    for (const arg of unwrapped.arguments) {
      if (arg.type === "SpreadElement") {
        continue
      }
      const unwrappedArg = unwrapExpression(arg)
      if (unwrappedArg?.type === "ArrowFunctionExpression") {
        if (unwrappedArg.body.type === "BlockStatement") {
          out.push(...extractJsxFromStatements(unwrappedArg.body.body, localVars))
        } else {
          out.push(...extractJsxFromExpression(unwrappedArg.body, localVars))
        }
      } else if (unwrappedArg?.type === "FunctionExpression" && unwrappedArg.body) {
        out.push(...extractJsxFromStatements(unwrappedArg.body.body, localVars))
      }
    }
    return out
  }
  return []
}

function extractJsxFromStatements(
  statements: ReadonlyArray<Statement>,
  inheritedVars: ReadonlyMap<string, ReadonlyArray<CompositionNode>>
): Array<CompositionNode> {
  const localVars = new Map(inheritedVars)
  const returned: Array<CompositionNode> = []

  const visitStatement = (stmt: Statement): void => {
    if (stmt.type === "VariableDeclaration") {
      for (const decl of stmt.declarations) {
        if (decl.id.type === "Identifier" && decl.init) {
          const nodes = extractJsxFromExpression(decl.init, localVars)
          if (nodes.length > 0) {
            localVars.set(decl.id.name, mergeCompositionSiblings(nodes))
          }
        }
      }
      return
    }
    if (stmt.type === "ReturnStatement") {
      if (stmt.argument) {
        returned.push(...extractJsxFromExpression(stmt.argument, localVars))
      }
      return
    }
    if (stmt.type === "BlockStatement") {
      for (const inner of stmt.body) {
        visitStatement(inner)
      }
      return
    }
    if (stmt.type === "IfStatement") {
      visitStatement(stmt.consequent)
      if (stmt.alternate) {
        visitStatement(stmt.alternate)
      }
      return
    }
    if (stmt.type === "SwitchStatement") {
      for (const switchCase of stmt.cases) {
        for (const inner of switchCase.consequent) {
          visitStatement(inner)
        }
      }
    }
  }

  for (const stmt of statements) {
    visitStatement(stmt)
  }

  const merged = mergeCompositionSiblings(returned)
  if (merged.length <= 1) {
    return merged
  }
  // Drop standalone early-return roots that are already nested inside another returned root.
  return merged.filter(
    (node, index) =>
      !merged.some(
        (other, otherIndex) =>
          otherIndex !== index && other.children.some((child) => compositionContainsName(child, node.name))
      )
  )
}

function findComponentFunctionBody(
  body: ReturnType<typeof parseSync>["program"]["body"],
  componentName: string
): FunctionBody | Expression | null {
  for (const stmt of body) {
    const decl =
      stmt.type === "ExportNamedDeclaration" || stmt.type === "ExportDefaultDeclaration"
        ? stmt.declaration
        : stmt
    if (!decl) {
      continue
    }
    if (decl.type === "FunctionDeclaration" && decl.id?.name === componentName && decl.body) {
      return decl.body
    }
    if (decl.type === "VariableDeclaration") {
      for (const item of decl.declarations) {
        if (item.id.type !== "Identifier" || item.id.name !== componentName) {
          continue
        }
        const init = unwrapExpression(item.init)
        if (init?.type === "ArrowFunctionExpression") {
          return init.body
        }
        if (init?.type === "FunctionExpression" && init.body) {
          return init.body
        }
      }
    }
  }
  return null
}

function collectCompoundSubcomponentExports(
  body: ReturnType<typeof parseSync>["program"]["body"],
  componentName: string
): Array<CompositionNode> {
  const names: Array<string> = []
  const seen = new Set<string>()
  const pushName = (name: string): void => {
    if (
      name !== componentName &&
      name.startsWith(componentName) &&
      /^[A-Z]/.test(name) &&
      !seen.has(name)
    ) {
      seen.add(name)
      names.push(name)
    }
  }
  for (const stmt of body) {
    if (stmt.type !== "ExportNamedDeclaration") {
      continue
    }
    if (stmt.declaration?.type === "FunctionDeclaration" && stmt.declaration.id) {
      pushName(stmt.declaration.id.name)
    } else if (stmt.declaration?.type === "VariableDeclaration") {
      for (const decl of stmt.declaration.declarations) {
        if (decl.id.type === "Identifier") {
          pushName(decl.id.name)
        }
      }
    }
    for (const spec of stmt.specifiers) {
      if (spec.exportKind === "type") {
        continue
      }
      const exported = spec.exported.type === "Identifier" ? spec.exported.name : spec.exported.value
      pushName(exported)
    }
  }
  return names.map((name) => ({ name, kind: "component", children: [] }))
}

export function extractComponentComposition(
  componentFile: string,
  componentName: string
): Array<CompositionNode> {
  if (!existsSync(componentFile)) {
    return []
  }
  const source = readFileSync(componentFile, "utf8")
  const parsed = parseSync(componentFile, source)
  const fnBody = findComponentFunctionBody(parsed.program.body, componentName)
  if (!fnBody) {
    return collectCompoundSubcomponentExports(parsed.program.body, componentName)
  }
  const emptyVars = new Map<string, ReadonlyArray<CompositionNode>>()
  let nodes =
    fnBody.type === "BlockStatement"
      ? extractJsxFromStatements(fnBody.body, emptyVars)
      : extractJsxFromExpression(fnBody, emptyVars)
  // Unwrap a single root slot/wrapper that represents the component itself (e.g. BoardCard -> board-card).
  if (nodes.length === 1 && nodes[0]) {
    const only = nodes[0]
    if (only.kind === "slot" && slugify(only.name) === slugify(componentName) && only.children.length > 0) {
      nodes = [...only.children]
    }
  }
  return nodes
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
  const conventionalCandidates = [
    join(rootDir, "components", `${inferredName}.tsx`),
    join(rootDir, "src", "components", `${inferredName}.tsx`),
    join(dirname(filePath), `${inferredName}.tsx`)
  ]
  const resolvedComponentFile =
    (importSpec ? resolveImportFile(filePath, importSpec) : undefined) ??
    conventionalCandidates.find((candidate) => existsSync(candidate))
  const props = resolvedComponentFile ? extractComponentProps(resolvedComponentFile, inferredName) : []
  const composition = resolvedComponentFile
    ? extractComponentComposition(resolvedComponentFile, inferredName)
    : []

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
    composition: composition.length > 0 ? composition : undefined,
    stories
  }
}

type WatchedFileStat = {
  path: string
  mtimeMs: number
  size: number
}

function isCachedManifestEnvelope(
  value: unknown,
  fingerprint: string
): value is { fingerprint: string; watchedFiles: ReadonlyArray<WatchedFileStat>; manifest: ComponentManifest } {
  if (typeof value !== "object" || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  if (record.fingerprint !== fingerprint || !Array.isArray(record.watchedFiles)) {
    return false
  }
  for (const item of record.watchedFiles) {
    if (typeof item !== "object" || item === null) {
      return false
    }
    const stat = item as Record<string, unknown>
    if (typeof stat.path !== "string" || typeof stat.mtimeMs !== "number" || typeof stat.size !== "number") {
      return false
    }
  }
  const manifest = record.manifest
  if (typeof manifest !== "object" || manifest === null) {
    return false
  }
  const m = manifest as Record<string, unknown>
  return (
    typeof m.generatedAt === "string" &&
    typeof m.rootDir === "string" &&
    Array.isArray(m.components) &&
    Array.isArray(m.stories)
  )
}

function watchedFilesMatch(watchedFiles: ReadonlyArray<WatchedFileStat>): boolean {
  for (const entry of watchedFiles) {
    if (!existsSync(entry.path)) {
      return false
    }
    const current = statSync(entry.path)
    if (current.mtimeMs !== entry.mtimeMs || current.size !== entry.size) {
      return false
    }
  }
  return true
}

function collectWatchedComponentFiles(
  rootDir: string,
  components: ReadonlyArray<ComponentEntry>
): Array<WatchedFileStat> {
  const seen = new Set<string>()
  const out: Array<WatchedFileStat> = []
  for (const component of components) {
    if (!component.componentFile) {
      continue
    }
    const baseDir = component.source?.rootDir ?? rootDir
    const absPath = resolve(baseDir, component.componentFile)
    if (seen.has(absPath) || !existsSync(absPath)) {
      continue
    }
    seen.add(absPath)
    const stat = statSync(absPath)
    out.push({ path: absPath, mtimeMs: stat.mtimeMs, size: stat.size })
  }
  return out
}

function computeManifestFingerprint(
  rootDir: string,
  storyFiles: ReadonlyArray<string>,
  storyGlobs?: ReadonlyArray<string>,
  tokensManifest?: string,
  composedScans?: ReadonlyArray<{ source: ComposeScanSource; storyFiles: ReadonlyArray<string> }>
): string {
  const parts: Array<string> = [rootDir]
  if (storyGlobs && storyGlobs.length > 0) {
    parts.push(`\0globs:${storyGlobs.join(",")}\0`)
  }
  const scanner = statSync(fileURLToPath(import.meta.url))
  parts.push(`\0${scanner.mtimeMs}:${scanner.size}\0`)
  for (const filePath of storyFiles) {
    const stat = statSync(filePath)
    parts.push(`${filePath}:${stat.mtimeMs}:${stat.size}\n`)
    const sibling = filePath.replace(/\.stories(\.[jt]sx?)$/, "$1")
    if (sibling !== filePath && existsSync(sibling)) {
      const siblingStat = statSync(sibling)
      parts.push(`${sibling}:${siblingStat.mtimeMs}:${siblingStat.size}\n`)
    }
  }
  if (composedScans && composedScans.length > 0) {
    for (const item of composedScans) {
      parts.push(`\0compose:${item.source.package}:${item.source.label}:${item.source.rootDir}\0`)
      for (const filePath of item.storyFiles) {
        const stat = statSync(filePath)
        parts.push(`${filePath}:${stat.mtimeMs}:${stat.size}\n`)
      }
    }
  }
  if (tokensManifest) {
    const tokenPath = resolve(rootDir, tokensManifest)
    if (existsSync(tokenPath)) {
      const tokenStat = statSync(tokenPath)
      parts.push(`${tokenPath}:${tokenStat.mtimeMs}:${tokenStat.size}\n`)
    }
  }
  return fastHash64(parts.join(""))
}

function cachePathFor(rootDir: string): string {
  const key = fastHash64(rootDir)
  return join(tmpdir(), `bench-manifest-${key}.json`)
}

function readCachedManifest(cacheFile: string, fingerprint: string): ComponentManifest | undefined {
  if (!existsSync(cacheFile)) {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(cacheFile, "utf8"))
    if (isCachedManifestEnvelope(parsed, fingerprint) && watchedFilesMatch(parsed.watchedFiles)) {
      return parsed.manifest
    }
  } catch (cause: unknown) {
    void cause
  }
  return undefined
}

export function resolveStoryDiskPath(
  rootDir: string,
  storyFile: string,
  source?: ComponentSource | undefined
): string {
  if (source) {
    const prefix = `${source.package}::`
    const rel = storyFile.startsWith(prefix) ? storyFile.slice(prefix.length) : storyFile
    return resolve(source.rootDir, rel)
  }
  return resolve(rootDir, storyFile)
}

export function resolveComponentDiskPath(
  rootDir: string,
  component: Pick<ComponentEntry, "componentFile" | "source">
): string | undefined {
  if (!component.componentFile) {
    return undefined
  }
  return resolve(component.source?.rootDir ?? rootDir, component.componentFile)
}

export function buildManifest(options: ScanOptions): ComponentManifest {
  const rootDir = resolve(options.rootDir)
  const storyFiles = findStoryFiles(rootDir, options.storyGlobs)
  const composedScans = (options.compose ?? []).map((source) => ({
    source,
    storyFiles: findStoryFiles(resolve(source.rootDir), source.storyGlobs)
  }))
  const fingerprint = computeManifestFingerprint(
    rootDir,
    storyFiles,
    options.storyGlobs,
    options.tokensManifest,
    composedScans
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

  for (const { source, storyFiles: composedFiles } of composedScans) {
    const composedRoot = resolve(source.rootDir)
    const tag: ComponentSource = {
      package: source.package,
      label: source.label,
      rootDir: composedRoot
    }
    for (const filePath of composedFiles) {
      const entry = parseStoryFile(composedRoot, filePath)
      if (!entry) {
        continue
      }
      const keyPrefix = `${source.package}::`
      const taggedStories: Array<StoryEntry> = entry.stories.map((story) => ({
        ...story,
        filePath: `${keyPrefix}${story.filePath}`,
        source: tag
      }))
      components.push({
        ...entry,
        storyFile: `${keyPrefix}${entry.storyFile}`,
        stories: taggedStories,
        source: tag
      })
      stories.push(...taggedStories)
    }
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
        const parsedTokens: unknown = JSON.parse(rawJson)
        if (typeof parsedTokens === "object" && parsedTokens !== null && !Array.isArray(parsedTokens)) {
          manifest.tokens = {
            path: options.tokensManifest,
            topLevelKeys: Object.keys(parsedTokens),
            rawJson
          }
        }
      } catch (cause: unknown) {
        void cause
      }
    }
  }

  const watchedFiles = collectWatchedComponentFiles(rootDir, components)
  const tempFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tempFile, JSON.stringify({ fingerprint, watchedFiles, manifest }), "utf8")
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
