import { existsSync, readFileSync } from "node:fs"
import { parseSync } from "oxc-parser"
import type {
  Declaration,
  Expression,
  JSXAttributeItem,
  JSXChild,
  JSXElement,
  JSXElementName,
  Statement
} from "oxc-parser"
import { fastHash64 } from "./bun-native.ts"
import type { BenchGraphRules } from "./config.ts"
import type { BenchLayer } from "./doc-sections.ts"
import { resolveComponentDiskPath, resolveStoryDiskPath, slugify } from "./manifest.ts"
import type { ComponentEntry, ComponentManifest, ComponentSource } from "./manifest.ts"

export type ComponentLayer = "Tokens" | "Primitives" | "Components" | "Blocks" | "Examples" | "Unknown"

const LAYER_RANK: Record<ComponentLayer, number> = {
  Tokens: 0,
  Primitives: 1,
  Components: 2,
  Blocks: 3,
  Examples: 4,
  Unknown: 99
}

export function layerForTitle(title: string): ComponentLayer {
  const top = title.split("/")[0]?.trim() ?? ""
  if (
    top === "Tokens" ||
    top === "Primitives" ||
    top === "Components" ||
    top === "Blocks" ||
    top === "Examples"
  ) {
    return top
  }
  return "Unknown"
}

export type SkeletonNodeKind = "ds" | "ui-sdk" | "html" | "external" | "control"

export type SkeletonNode = {
  tag: string
  canonical: string
  kind: SkeletonNodeKind
  slot?: string | undefined
  role?: string | undefined
  propNames: ReadonlyArray<string>
  children: ReadonlyArray<SkeletonNode>
  size: number
  hash: string
}

export type CompositionSmellCode =
  | "boolean-prop-soup"
  | "prop-bloat"
  | "slot-escape-hatch-sprawl"
  | "conditional-jsx-branching"
  | "raw-html-reimplementation"
  | "example-private-markup"
  | "example-bypasses-blocks"

export type CompositionSmell = {
  code: CompositionSmellCode
  component: string
  layer: ComponentLayer
  file: string
  message: string
  suggestion: string
}

export type LayerInversion = {
  from: string
  fromLayer: ComponentLayer
  to: string
  toLayer: ComponentLayer
  message: string
}

export type RepeatedMotif = {
  hash: string
  signature: string
  nodeCount: number
  occurrences: ReadonlyArray<{ component: string; title: string; layer: ComponentLayer }>
}

export type StyleSignature = {
  cssVariables: ReadonlyArray<string>
  dataSlots: ReadonlyArray<string>
  dataAttributes: ReadonlyArray<string>
  classTokens: ReadonlyArray<string>
  uiSdkPrimitives: ReadonlyArray<string>
}

export type ComponentGraphNode = {
  id: string
  name: string
  title: string
  layer: ComponentLayer
  storyFile: string
  componentFile?: string | undefined
  source?: ComponentSource | undefined
  uses: ReadonlyArray<string>
  usedBy: ReadonlyArray<string>
  fanIn: number
  fanOut: number
  instability: number
  dsCoverageRatio: number | null
  conditionalBranches: number
  skeleton: ReadonlyArray<SkeletonNode>
  style: StyleSignature
  smells: ReadonlyArray<CompositionSmell>
}

export type CompositionGraph = {
  rootDir: string
  totalComponents: number
  nodes: ReadonlyArray<ComponentGraphNode>
  layerInversions: ReadonlyArray<LayerInversion>
  cycles: ReadonlyArray<ReadonlyArray<string>>
  orphans: ReadonlyArray<{ id: string; name: string; title: string; layer: ComponentLayer }>
  repeatedMotifs: ReadonlyArray<RepeatedMotif>
  smells: ReadonlyArray<CompositionSmell>
}

type ImportBinding = {
  source: string
  importedName: string
}

const NATIVE_BOOLEAN_PROPS = new Set([
  "disabled",
  "required",
  "readOnly",
  "autoFocus",
  "checked",
  "defaultChecked",
  "open",
  "defaultOpen",
  "loading",
  "hidden",
  "multiple",
  "selected",
  // Orthogonal presentation/typography flags (not mutually exclusive state machines)
  "mono",
  "truncate",
  "muted",
  "strong",
  "italic",
  "nowrap",
  "tabularNums",
  "uppercase",
  "fullWidth"
])

const STANDARD_CONTROL_PROPS = new Set([
  "value",
  "defaultValue",
  "onValueChange",
  "onChange",
  "name",
  "disabled",
  "readOnly",
  "required",
  "placeholder",
  "description",
  "error",
  "aria-label",
  "aria-labelledby",
  "aria-describedby",
  "id",
  "children"
])

const LAYOUT_HTML_TAGS = new Set(["div", "span", "section", "article", "header", "footer", "main", "aside", "nav", "p", "ul", "ol", "li"])
const INTERACTIVE_HTML_TAGS = new Set(["button", "input", "select", "textarea", "dialog"])
const INTERACTIVE_ROLES = new Set([
  "button",
  "dialog",
  "alertdialog",
  "listbox",
  "menu",
  "menubar",
  "menuitem",
  "tablist",
  "tab",
  "switch",
  "slider",
  "radiogroup",
  "radio",
  "combobox",
  "tooltip",
  "tree"
])

function fnv1a64(input: string): string {
  return fastHash64(input)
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
          : "this"
    return `${left}.${name.property.name}`
  }
  return `${name.namespace.name}:${name.name.name}`
}

function readStaticStringAttr(attributes: ReadonlyArray<JSXAttributeItem>, attrName: string): string | undefined {
  for (const attr of attributes) {
    if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier" || attr.name.name !== attrName) {
      continue
    }
    if (attr.value?.type === "Literal" && typeof attr.value.value === "string") {
      return attr.value.value
    }
    if (
      attr.value?.type === "JSXExpressionContainer" &&
      attr.value.expression.type === "Literal" &&
      typeof attr.value.expression.value === "string"
    ) {
      return attr.value.expression.value
    }
  }
  return undefined
}

function collectClassStringsFromExpr(expr: Expression | null | undefined, out: Set<string>): void {
  if (!expr) {
    return
  }
  if (expr.type === "Literal" && typeof expr.value === "string") {
    for (const token of expr.value.split(/\s+/)) {
      if (token.trim().length > 0) {
        out.add(token.trim())
      }
    }
    return
  }
  if (expr.type === "TemplateLiteral") {
    for (const quasi of expr.quasis) {
      for (const token of quasi.value.raw.split(/\s+/)) {
        if (token.trim().length > 0) {
          out.add(token.trim())
        }
      }
    }
    for (const sub of expr.expressions) {
      collectClassStringsFromExpr(sub, out)
    }
    return
  }
  if (expr.type === "CallExpression") {
    for (const arg of expr.arguments) {
      if (arg.type !== "SpreadElement") {
        collectClassStringsFromExpr(arg, out)
      }
    }
    return
  }
  if (expr.type === "ConditionalExpression") {
    collectClassStringsFromExpr(expr.consequent, out)
    collectClassStringsFromExpr(expr.alternate, out)
    return
  }
  if (expr.type === "LogicalExpression") {
    collectClassStringsFromExpr(expr.left, out)
    collectClassStringsFromExpr(expr.right, out)
    return
  }
  if (expr.type === "ArrayExpression") {
    for (const elem of expr.elements) {
      if (elem && elem.type !== "SpreadElement") {
        collectClassStringsFromExpr(elem, out)
      }
    }
  }
}

function collectImports(body: ReadonlyArray<Statement>): Map<string, ImportBinding> {
  const map = new Map<string, ImportBinding>()
  for (const stmt of body) {
    if (stmt.type !== "ImportDeclaration") {
      continue
    }
    const source = stmt.source.value
    for (const spec of stmt.specifiers) {
      if (spec.type === "ImportSpecifier") {
        const importedName =
          spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value)
        map.set(spec.local.name, { source, importedName })
      } else if (spec.type === "ImportDefaultSpecifier") {
        map.set(spec.local.name, { source, importedName: "default" })
      } else if (spec.type === "ImportNamespaceSpecifier") {
        map.set(spec.local.name, { source, importedName: "*" })
      }
    }
  }
  return map
}

type WalkContext = {
  imports: ReadonlyMap<string, ImportBinding>
  dsLookup: ReadonlyMap<string, ComponentEntry>
  selfName: string
  layer: ComponentLayer
  usesSet: Set<string>
  classTokens: Set<string>
  uiSdkPrimitives: Set<string>
  rawHtmlHotspots: Array<string>
  examplePrivateSlots: Array<string>
  totalNonLayoutJsx: number
  dsOrUiSdkJsx: number
  conditionalBranches: number
}

function classifyTag(
  rawTag: string,
  ctx: WalkContext
): { canonical: string; kind: SkeletonNodeKind; resolvedId?: string | undefined } {
  const rootSymbol = rawTag.split(".")[0] ?? rawTag
  const isIntrinsic = /^[a-z]/.test(rawTag) && !rawTag.startsWith("ui-")
  if (isIntrinsic) {
    return { canonical: rawTag, kind: "html" }
  }
  if (rawTag.startsWith("ui-")) {
    ctx.uiSdkPrimitives.add(rawTag)
    return { canonical: rawTag, kind: "ui-sdk" }
  }
  const binding = ctx.imports.get(rootSymbol)
  if (binding?.source.startsWith("@ui-sdk/")) {
    const prim = binding.source.split("/").at(-1) ?? rawTag
    ctx.uiSdkPrimitives.add(prim)
    return { canonical: `ui-sdk:${prim}:${rawTag}`, kind: "ui-sdk" }
  }
  const byExact = ctx.dsLookup.get(rawTag.toLowerCase())
  const byRoot = ctx.dsLookup.get(rootSymbol.toLowerCase())
  const byImported = binding ? ctx.dsLookup.get(binding.importedName.toLowerCase()) : undefined
  const matched = byExact ?? byRoot ?? byImported
  if (matched && matched.name !== ctx.selfName) {
    const id = slugify(matched.title)
    ctx.usesSet.add(id)
    return { canonical: `ds:${matched.name}`, kind: "ds", resolvedId: id }
  }
  return { canonical: binding ? `${binding.source}:${binding.importedName}` : rawTag, kind: "external" }
}

function buildSkeletonFromElement(element: JSXElement, ctx: WalkContext): SkeletonNode | null {
  const tag = formatJsxName(element.openingElement.name)
  const slot = readStaticStringAttr(element.openingElement.attributes, "data-slot")
  const role = readStaticStringAttr(element.openingElement.attributes, "role")
  const propNames: Array<string> = []
  let hasOnClick = false

  for (const attr of element.openingElement.attributes) {
    if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") {
      continue
    }
    const name = attr.name.name
    if (name === "key" || name === "ref") {
      continue
    }
    if (name === "onClick") {
      hasOnClick = true
    }
    if (name === "className") {
      if (attr.value?.type === "Literal" && typeof attr.value.value === "string") {
        for (const token of attr.value.value.split(/\s+/)) {
          if (token.trim().length > 0) {
            ctx.classTokens.add(token.trim())
          }
        }
      } else if (attr.value?.type === "JSXExpressionContainer" && attr.value.expression.type !== "JSXEmptyExpression") {
        collectClassStringsFromExpr(attr.value.expression, ctx.classTokens)
      }
      continue
    }
    if (!name.startsWith("aria-")) {
      propNames.push(name)
    }
  }

  const classified = classifyTag(tag, ctx)
  if (classified.kind === "ds" || classified.kind === "ui-sdk") {
    ctx.dsOrUiSdkJsx += 1
    ctx.totalNonLayoutJsx += 1
  } else if (classified.kind === "html") {
    if (!LAYOUT_HTML_TAGS.has(tag)) {
      ctx.totalNonLayoutJsx += 1
    }
    if (ctx.layer === "Examples" && slot) {
      ctx.examplePrivateSlots.push(`<${tag} data-slot="${slot}">`)
    }
    if (INTERACTIVE_HTML_TAGS.has(tag)) {
      // Components like ImageCard or Item legitimately render a slotted semantic <button data-slot="...">.
      if (!(ctx.layer === "Components" && slot)) {
        ctx.rawHtmlHotspots.push(`<${tag}>`)
      }
    } else if (role && INTERACTIVE_ROLES.has(role)) {
      ctx.rawHtmlHotspots.push(`<${tag} role="${role}">`)
    } else if (hasOnClick && (tag === "div" || tag === "span")) {
      ctx.rawHtmlHotspots.push(`<${tag} onClick>`)
    }
  } else {
    ctx.totalNonLayoutJsx += 1
  }

  const children: Array<SkeletonNode> = []
  for (const child of element.children) {
    collectSkeletonFromChild(child, ctx, children)
  }

  // Collapse transparent single-child wrappers (unstyled <div>/<span> with no slot/role/onClick).
  if (
    classified.kind === "html" &&
    (tag === "div" || tag === "span") &&
    !slot &&
    !role &&
    !hasOnClick &&
    children.length === 1 &&
    children[0]
  ) {
    return children[0]
  }

  const sortedProps = [...new Set(propNames)].toSorted()
  const size = 1 + children.reduce((sum, item) => sum + item.size, 0)
  const hashInput = `${classified.canonical}|${slot ?? ""}|${role ?? ""}|${sortedProps.join(",")}|[${children.map((c) => c.hash).join(",")}]`

  return {
    tag,
    canonical: classified.canonical,
    kind: classified.kind,
    ...(slot ? { slot } : {}),
    ...(role ? { role } : {}),
    propNames: sortedProps,
    children,
    size,
    hash: fnv1a64(hashInput)
  }
}

export type BuildCompositionGraphOptions = {
  rules?: BenchGraphRules | undefined
  isConsumerApp?: boolean | undefined
}

const SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polygon",
  "polyline",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "mask",
  "pattern",
  "use",
  "symbol",
  "text",
  "tspan",
  "animate",
  "animateTransform",
  "animateMotion",
  "set",
  "filter",
  "feGaussianBlur",
  "feOffset",
  "feMerge",
  "feMergeNode",
  "feDropShadow",
  "title",
  "desc"
])

function isPureSvgOrIconNode(node: SkeletonNode): boolean {
  if (SVG_TAGS.has(node.tag)) {
    return node.children.every(isPureSvgOrIconNode)
  }
  if (node.size === 1 && /Icon$/.test(node.tag)) {
    return true
  }
  return false
}

function isPureSvgOrIconBranch(nodes: ReadonlyArray<SkeletonNode>): boolean {
  return nodes.length > 0 && nodes.every(isPureSvgOrIconNode)
}

function collectSkeletonFromExpr(expr: Expression | null | undefined, ctx: WalkContext, out: Array<SkeletonNode>): void {
  if (!expr) {
    return
  }
  if (expr.type === "JSXElement") {
    const node = buildSkeletonFromElement(expr, ctx)
    if (node) {
      out.push(node)
    }
    return
  }
  if (expr.type === "JSXFragment") {
    for (const child of expr.children) {
      collectSkeletonFromChild(child, ctx, out)
    }
    return
  }
  if (expr.type === "ParenthesizedExpression" || expr.type === "TSAsExpression" || expr.type === "TSSatisfiesExpression") {
    collectSkeletonFromExpr(expr.expression, ctx, out)
    return
  }
  if (expr.type === "ConditionalExpression") {
    const consequentBranches: Array<SkeletonNode> = []
    const alternateBranches: Array<SkeletonNode> = []
    collectSkeletonFromExpr(expr.consequent, ctx, consequentBranches)
    collectSkeletonFromExpr(expr.alternate, ctx, alternateBranches)
    const branches = [...consequentBranches, ...alternateBranches]
    if (branches.length > 0) {
      // Only count true two-way structural branching (`cond ? <ModeA /> : <ModeB />`),
      // ignoring optional-field guards (`phone ? <Text/> : null`) and pure SVG / leaf-icon switches.
      if (
        consequentBranches.length > 0 &&
        alternateBranches.length > 0 &&
        !(isPureSvgOrIconBranch(consequentBranches) && isPureSvgOrIconBranch(alternateBranches))
      ) {
        ctx.conditionalBranches += 1
      }
      const size = 1 + branches.reduce((s, n) => s + n.size, 0)
      out.push({
        tag: "Cond",
        canonical: "control:cond",
        kind: "control",
        propNames: [],
        children: branches,
        size,
        hash: fnv1a64(`cond|[${branches.map((b) => b.hash).join(",")}]`)
      })
    }
    return
  }
  if (expr.type === "LogicalExpression") {
    if (expr.operator === "&&" || expr.operator === "||" || expr.operator === "??") {
      const branches: Array<SkeletonNode> = []
      collectSkeletonFromExpr(expr.right, ctx, branches)
      if (branches.length > 0) {
        // Optional-presence guards (`subtitle && <Text>...</Text>`) do not count as multi-mode branching.
        const size = 1 + branches.reduce((s, n) => s + n.size, 0)
        out.push({
          tag: "Cond",
          canonical: "control:cond",
          kind: "control",
          propNames: [],
          children: branches,
          size,
          hash: fnv1a64(`cond|[${branches.map((b) => b.hash).join(",")}]`)
        })
      }
    }
    return
  }
  if (expr.type === "CallExpression") {
    const isMap =
      expr.callee.type === "MemberExpression" &&
      expr.callee.property.type === "Identifier" &&
      expr.callee.property.name === "map"
    const nested: Array<SkeletonNode> = []
    for (const arg of expr.arguments) {
      if ((arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") && arg.body) {
        if (arg.body.type === "BlockStatement") {
          for (const stmt of arg.body.body) {
            collectSkeletonFromStatement(stmt, ctx, nested)
          }
        } else {
          collectSkeletonFromExpr(arg.body, ctx, nested)
        }
      } else if (arg.type !== "SpreadElement") {
        collectSkeletonFromExpr(arg, ctx, nested)
      }
    }
    if (isMap && nested.length > 0) {
      const size = 1 + nested.reduce((s, n) => s + n.size, 0)
      out.push({
        tag: "Loop",
        canonical: "control:loop",
        kind: "control",
        propNames: [],
        children: nested,
        size,
        hash: fnv1a64(`loop|[${nested.map((b) => b.hash).join(",")}]`)
      })
    } else {
      out.push(...nested)
    }
  }
}

function collectSkeletonFromChild(child: JSXChild, ctx: WalkContext, out: Array<SkeletonNode>): void {
  if (child.type === "JSXElement") {
    const node = buildSkeletonFromElement(child, ctx)
    if (node) {
      out.push(node)
    }
  } else if (child.type === "JSXFragment") {
    for (const nested of child.children) {
      collectSkeletonFromChild(nested, ctx, out)
    }
  } else if (child.type === "JSXExpressionContainer" && child.expression.type !== "JSXEmptyExpression") {
    collectSkeletonFromExpr(child.expression, ctx, out)
  }
}

function collectSkeletonFromStatement(stmt: Statement, ctx: WalkContext, out: Array<SkeletonNode>): void {
  if (stmt.type === "ReturnStatement") {
    collectSkeletonFromExpr(stmt.argument, ctx, out)
  } else if (stmt.type === "BlockStatement") {
    for (const inner of stmt.body) {
      collectSkeletonFromStatement(inner, ctx, out)
    }
  } else if (stmt.type === "IfStatement") {
    collectSkeletonFromStatement(stmt.consequent, ctx, out)
    if (stmt.alternate) {
      collectSkeletonFromStatement(stmt.alternate, ctx, out)
    }
  } else if (stmt.type === "VariableDeclaration") {
    for (const decl of stmt.declarations) {
      collectSkeletonFromExpr(decl.init, ctx, out)
    }
  }
}

function collectSkeletonFromDeclaration(decl: Declaration, ctx: WalkContext, out: Array<SkeletonNode>): void {
  if (decl.type === "FunctionDeclaration" && decl.body) {
    for (const stmt of decl.body.body) {
      collectSkeletonFromStatement(stmt, ctx, out)
    }
  } else if (decl.type === "VariableDeclaration") {
    for (const item of decl.declarations) {
      const init = item.init
      if (!init) {
        continue
      }
      if ((init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") && init.body) {
        if (init.body.type === "BlockStatement") {
          for (const stmt of init.body.body) {
            collectSkeletonFromStatement(stmt, ctx, out)
          }
        } else {
          collectSkeletonFromExpr(init.body, ctx, out)
        }
      } else if (init.type === "CallExpression") {
        for (const arg of init.arguments) {
          if ((arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") && arg.body) {
            if (arg.body.type === "BlockStatement") {
              for (const stmt of arg.body.body) {
                collectSkeletonFromStatement(stmt, ctx, out)
              }
            } else {
              collectSkeletonFromExpr(arg.body, ctx, out)
            }
          }
        }
      }
    }
  }
}

function collectRegexMatches(source: string, pattern: RegExp): Array<string> {
  const found = new Set<string>()
  for (const match of source.matchAll(pattern)) {
    const val = match[1]
    if (val) {
      found.add(val)
    }
  }
  return Array.from(found).toSorted()
}

function isPureBooleanPropType(rawType: string): boolean {
  if (rawType.includes("=>")) {
    return false
  }
  const parts = rawType
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== "undefined" && part !== "null")
  return parts.length > 0 && parts.every((part) => part === "boolean" || part === "true" || part === "false")
}

function detectComponentSmells(
  component: ComponentEntry,
  layer: ComponentLayer,
  file: string,
  conditionalBranches: number,
  rawHtmlHotspots: ReadonlyArray<string>,
  knownDsNames: ReadonlySet<string>,
  options?: BuildCompositionGraphOptions
): Array<CompositionSmell> {
  const smells: Array<CompositionSmell> = []
  if (layer === "Tokens" || layer === "Examples") {
    return smells
  }
  const ignoredSmells = new Set(options?.rules?.ignoreSmells ?? [])
  const layerKey = layer !== "Unknown" ? (layer as BenchLayer) : undefined
  const defaultMaxProps = options?.isConsumerApp && layer === "Blocks" ? 24 : 10
  const maxProps =
    layerKey && options?.rules?.maxProps?.[layerKey] !== undefined
      ? options.rules.maxProps[layerKey]
      : defaultMaxProps
  const defaultMaxBranches = options?.isConsumerApp && layer === "Blocks" ? 12 : 4
  const maxBranches =
    layerKey && options?.rules?.maxConditionalBranches?.[layerKey] !== undefined
      ? options.rules.maxConditionalBranches[layerKey]
      : defaultMaxBranches

  const nonNativeBooleans = component.props.filter(
    (prop) =>
      isPureBooleanPropType(prop.type) &&
      !NATIVE_BOOLEAN_PROPS.has(prop.name) &&
      !/^aria-/.test(prop.name)
  )
  if (nonNativeBooleans.length >= 3) {
    smells.push({
      code: "boolean-prop-soup",
      component: component.name,
      layer,
      file,
      message: `${component.name} declares ${nonNativeBooleans.length} custom boolean props (${nonNativeBooleans.map((p) => p.name).join(", ")}), creating ${2 ** nonNativeBooleans.length} implicit states.`,
      suggestion:
        "Replace layout/region booleans (show*/hide*/has*) with compound subparts or children composition, and replace mode booleans with a discriminated variant union."
    })
  }

  const customProps = component.props.filter(
    (prop) => !STANDARD_CONTROL_PROPS.has(prop.name) && !prop.name.startsWith("aria-")
  )
  if (maxProps > 0 && customProps.length > maxProps) {
    smells.push({
      code: "prop-bloat",
      component: component.name,
      layer,
      file,
      message: `${component.name} exposes ${customProps.length} custom props (${component.props.length} total, excluding standard form/control props).`,
      suggestion:
        "Split into composable compound parts (Root + Header/Body/Footer) or accept children instead of config props."
    })
  }

  const namedSlotProps = component.props.filter(
    (prop) => prop.name !== "children" && /\b(?:ReactNode|ReactElement)\b/.test(prop.type)
  )
  const escapeHatchProps = component.props.filter(
    (prop) => /^render[A-Z]/.test(prop.name) || /(?:ClassName|Props)$/.test(prop.name)
  )
  if (namedSlotProps.length >= 4 || escapeHatchProps.length >= 2) {
    const flagged = [...new Set([...namedSlotProps, ...escapeHatchProps].map((p) => p.name))]
    smells.push({
      code: "slot-escape-hatch-sprawl",
      component: component.name,
      layer,
      file,
      message: `${component.name} has ${flagged.length} slot/escape-hatch props (${flagged.join(", ")}).`,
      suggestion:
        "Convert excess ReactNode / *ClassName / render* props into explicit compound subparts composed via children."
    })
  }

  if (maxBranches > 0 && conditionalBranches >= maxBranches) {
    smells.push({
      code: "conditional-jsx-branching",
      component: component.name,
      layer,
      file,
      message: `${component.name} contains ${conditionalBranches} conditional JSX branches toggling subtrees.`,
      suggestion:
        "Invert control by moving optional structural regions to call-site composition or explicit variant components."
    })
  }

  if ((layer === "Components" || layer === "Blocks") && rawHtmlHotspots.length > 0) {
    const uniqueHotspots = [...new Set(rawHtmlHotspots)]
    const replaceable = uniqueHotspots.filter((tag) => {
      if (tag === "<button>" && knownDsNames.has("Button")) return true
      if (tag === "<dialog>" && (knownDsNames.has("Dialog") || knownDsNames.has("AlertDialog"))) return true
      if (tag === "<select>" && knownDsNames.has("Select")) return true
      if (tag === "<input>" && (knownDsNames.has("Input") || knownDsNames.has("TextField"))) return true
      if (tag.includes("onClick") || tag.includes("role=")) return true
      return false
    })
    if (replaceable.length > 0 && component.name !== "Button" && component.name !== "Input" && component.name !== "Dialog" && component.name !== "Select") {
      smells.push({
        code: "raw-html-reimplementation",
        component: component.name,
        layer,
        file,
        message: `${component.name} (${layer}) renders raw interactive HTML (${replaceable.join(", ")}) instead of composing existing Primitives/Components.`,
        suggestion:
          "Compose the matching design system Primitive or Component instead of hand-rolling interactive HTML."
      })
    }
  }

  return ignoredSmells.size > 0 ? smells.filter((s) => !ignoredSmells.has(s.code)) : smells
}

function findTarjanCycles(adjacency: ReadonlyMap<string, ReadonlyArray<string>>): Array<Array<string>> {
  let index = 0
  const indices = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: Array<string> = []
  const cycles: Array<Array<string>> = []

  const strongConnect = (v: string): void => {
    indices.set(v, index)
    lowlink.set(v, index)
    index += 1
    stack.push(v)
    onStack.add(v)

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w)
        lowlink.set(v, Math.min(lowlink.get(v) ?? 0, lowlink.get(w) ?? 0))
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v) ?? 0, indices.get(w) ?? 0))
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: Array<string> = []
      while (stack.length > 0) {
        const w = stack.pop()
        if (!w) break
        onStack.delete(w)
        scc.push(w)
        if (w === v) break
      }
      if (scc.length > 1) {
        cycles.push(scc.toSorted())
      }
    }
  }

  for (const node of adjacency.keys()) {
    if (!indices.has(node)) {
      strongConnect(node)
    }
  }

  return cycles
}

function summarizeSkeleton(node: SkeletonNode, depth = 0): string {
  if (depth >= 2 || node.children.length === 0) {
    return node.tag
  }
  const inner = node.children
    .slice(0, 4)
    .map((child) => summarizeSkeleton(child, depth + 1))
    .join(" + ")
  const more = node.children.length > 4 ? " + …" : ""
  return `${node.tag}(${inner}${more})`
}

function mineClosedRepeatedMotifs(nodes: ReadonlyArray<ComponentGraphNode>): Array<RepeatedMotif> {
  type Entry = {
    node: SkeletonNode
    components: Map<string, { component: string; title: string; layer: ComponentLayer }>
    parentHashes: Set<string>
  }

  const byHash = new Map<string, Entry>()

  const visit = (
    skel: SkeletonNode,
    comp: ComponentGraphNode,
    parentHash: string | undefined
  ): void => {
    if (skel.size >= 3) {
      let entry = byHash.get(skel.hash)
      if (!entry) {
        entry = { node: skel, components: new Map(), parentHashes: new Set() }
        byHash.set(skel.hash, entry)
      }
      entry.components.set(comp.id, { component: comp.name, title: comp.title, layer: comp.layer })
      if (parentHash) {
        entry.parentHashes.add(parentHash)
      }
    }
    for (const child of skel.children) {
      visit(child, comp, skel.size >= 3 ? skel.hash : parentHash)
    }
  }

  for (const comp of nodes) {
    if (comp.layer === "Tokens" || comp.layer === "Examples") {
      continue
    }
    for (const root of comp.skeleton) {
      visit(root, comp, undefined)
    }
  }

  const motifs: Array<RepeatedMotif> = []
  for (const [hash, entry] of byHash.entries()) {
    if (entry.components.size < 2) {
      continue
    }
    // Closed/maximal pruning: skip if a parent subtree has the exact same occurrence set.
    let shadowedByParent = false
    for (const parentHash of entry.parentHashes) {
      const parent = byHash.get(parentHash)
      if (parent && parent.components.size === entry.components.size) {
        shadowedByParent = true
        break
      }
    }
    if (shadowedByParent) {
      continue
    }
    motifs.push({
      hash,
      signature: summarizeSkeleton(entry.node),
      nodeCount: entry.node.size,
      occurrences: [...entry.components.values()].toSorted((a, b) => a.component.localeCompare(b.component))
    })
  }

  return motifs.toSorted(
    (a, b) => b.occurrences.length - a.occurrences.length || b.nodeCount - a.nodeCount
  )
}

function declarationNames(decl: Declaration): Array<string> {
  if (decl.type === "FunctionDeclaration") {
    return decl.id?.name ? [decl.id.name] : []
  }
  if (decl.type === "VariableDeclaration") {
    const names: Array<string> = []
    for (const item of decl.declarations) {
      if (item.id.type === "Identifier") {
        names.push(item.id.name)
      }
    }
    return names
  }
  return []
}

function collectReferencedTags(nodes: ReadonlyArray<SkeletonNode>, out: Set<string>): void {
  for (const node of nodes) {
    const root = node.tag.split(".")[0] ?? node.tag
    if (/^[A-Z]/.test(root)) {
      out.add(root)
    }
    collectReferencedTags(node.children, out)
  }
}

function collectReachableDecls(
  rootDecl: Declaration,
  allDecls: ReadonlyArray<Declaration>,
  ctx: WalkContext,
  skeleton: Array<SkeletonNode>
): Array<Declaration> {
  const byName = new Map<string, Declaration>()
  for (const decl of allDecls) {
    for (const name of declarationNames(decl)) {
      byName.set(name, decl)
    }
  }
  const visited = new Set<Declaration>()
  const queue: Array<Declaration> = [rootDecl]
  const collected: Array<Declaration> = []

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current || visited.has(current)) continue
    visited.add(current)
    collected.push(current)

    const localSkeleton: Array<SkeletonNode> = []
    collectSkeletonFromDeclaration(current, ctx, localSkeleton)
    skeleton.push(...localSkeleton)

    const refs = new Set<string>()
    collectReferencedTags(localSkeleton, refs)
    for (const ref of refs) {
      const helper = byName.get(ref)
      if (helper && !visited.has(helper)) {
        queue.push(helper)
      }
    }
  }
  return collected
}

export function buildCompositionGraph(
  rootDir: string,
  manifest: ComponentManifest,
  options?: BuildCompositionGraphOptions
): CompositionGraph {
  const dsLookup = new Map<string, ComponentEntry>()
  const knownDsNames = new Set<string>()
  for (const component of manifest.components) {
    dsLookup.set(component.name.toLowerCase(), component)
    knownDsNames.add(component.name)
  }

  const rawNodes: Array<{
    id: string
    component: ComponentEntry
    layer: ComponentLayer
    uses: Array<string>
    dsCoverageRatio: number | null
    conditionalBranches: number
    skeleton: Array<SkeletonNode>
    style: StyleSignature
    smells: Array<CompositionSmell>
  }> = []

  for (const component of manifest.components) {
    const id = slugify(component.title)
    const layer = layerForTitle(component.title)
    const componentAbs =
      resolveComponentDiskPath(rootDir, component) ??
      (layer === "Examples" ? resolveStoryDiskPath(rootDir, component.storyFile, component.source) : null)
    const source = componentAbs && existsSync(componentAbs) ? readFileSync(componentAbs, "utf8") : ""

    const ctx: WalkContext = {
      imports: new Map(),
      dsLookup,
      selfName: component.name,
      layer,
      usesSet: new Set(),
      classTokens: new Set(),
      uiSdkPrimitives: new Set(),
      rawHtmlHotspots: [],
      examplePrivateSlots: [],
      totalNonLayoutJsx: 0,
      dsOrUiSdkJsx: 0,
      conditionalBranches: 0
    }
    const skeleton: Array<SkeletonNode> = []
    let styleSource = source

    if (componentAbs && source) {
      try {
        const parsed = parseSync(componentAbs, source, { sourceType: "module" })
        ctx.imports = collectImports(parsed.program.body)
        const decls: Array<Declaration> = []
        for (const stmt of parsed.program.body) {
          const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
          if (decl && (decl.type === "FunctionDeclaration" || decl.type === "VariableDeclaration")) {
            decls.push(decl)
          }
        }
        const matchedDecl = decls.find((decl) => declarationNames(decl).includes(component.name))
        if (matchedDecl) {
          const reached = collectReachableDecls(matchedDecl, decls, ctx, skeleton)
          styleSource = reached.map((d) => source.slice(d.start, d.end)).join("\n")
        } else {
          for (const decl of decls) {
            collectSkeletonFromDeclaration(decl, ctx, skeleton)
          }
        }
      } catch {
        // Skip unparseable files gracefully.
      }
    }

    const style: StyleSignature = {
      cssVariables: styleSource ? collectRegexMatches(styleSource, /(--[a-z][a-z0-9-]*)/g) : [],
      dataSlots: styleSource ? collectRegexMatches(styleSource, /data-slot=["']([a-zA-Z0-9_-]+)["']/g) : [],
      dataAttributes: styleSource
        ? collectRegexMatches(styleSource, /\b(data-[a-z][a-z0-9-]*)\b/g).filter(
            (attr) => attr !== "data-slot" && attr !== "data-testid"
          )
        : [],
      classTokens: [...ctx.classTokens].toSorted(),
      uiSdkPrimitives: [...ctx.uiSdkPrimitives].toSorted()
    }

    const dsCoverageRatio =
      layer === "Primitives" || layer === "Tokens"
        ? null
        : ctx.totalNonLayoutJsx > 0
          ? Number((ctx.dsOrUiSdkJsx / ctx.totalNonLayoutJsx).toFixed(2))
          : 1

    const smells = detectComponentSmells(
      component,
      layer,
      component.componentFile ?? component.storyFile,
      ctx.conditionalBranches,
      ctx.rawHtmlHotspots,
      knownDsNames,
      options
    )
    const ignoredSmells = new Set(options?.rules?.ignoreSmells ?? [])
    if (layer === "Examples" && !ignoredSmells.has("example-private-markup")) {
      const privateMarkup = [...new Set([...ctx.examplePrivateSlots, ...ctx.rawHtmlHotspots])]
      if (privateMarkup.length > 0) {
        smells.push({
          code: "example-private-markup",
          component: component.name,
          layer,
          file: component.componentFile ?? component.storyFile,
          message: `Example ${component.name} defines private markup (${privateMarkup.join(", ")}) that consumers cannot import.`,
          suggestion:
            "Extract private UI/data-slot markup into a real exported Primitive, Component, or Block so both Examples and app consumers compose the same component."
        })
      }
    }

    rawNodes.push({
      id,
      component,
      layer,
      uses: [...ctx.usesSet].toSorted(),
      dsCoverageRatio,
      conditionalBranches: ctx.conditionalBranches,
      skeleton,
      style,
      smells
    })
  }

  const usedByMap = new Map<string, Set<string>>()
  const nodeById = new Map(rawNodes.map((n) => [n.id, n]))
  const hasBlocksLayer = rawNodes.some((n) => n.layer === "Blocks")
  const ignoredSmellsGlobal = new Set(options?.rules?.ignoreSmells ?? [])
  for (const node of rawNodes) {
    for (const dep of node.uses) {
      const set = usedByMap.get(dep) ?? new Set<string>()
      set.add(node.id)
      usedByMap.set(dep, set)
    }
    if (
      node.layer === "Examples" &&
      hasBlocksLayer &&
      !ignoredSmellsGlobal.has("example-bypasses-blocks")
    ) {
      const depLayers = node.uses.map((dep) => nodeById.get(dep)?.layer)
      const blockCount = depLayers.filter((l) => l === "Blocks").length
      const lowLevelCount = depLayers.filter((l) => l === "Primitives" || l === "Components").length
      if (blockCount === 0 && lowLevelCount >= 4) {
        node.smells.push({
          code: "example-bypasses-blocks",
          component: node.component.name,
          layer: node.layer,
          file: node.component.componentFile ?? node.component.storyFile,
          message: `Example ${node.component.name} assembles ${lowLevelCount} low-level Primitives/Components with 0 Blocks.`,
          suggestion:
            "Extract the repeated composition into a reusable Blocks/* component and compose it here so app consumers can import the same Block."
        })
      }
    }
  }

  const nodes: Array<ComponentGraphNode> = rawNodes.map((raw) => {
    const usedBy = [...(usedByMap.get(raw.id) ?? [])].toSorted()
    const fanIn = usedBy.length
    const fanOut = raw.uses.length
    const instability = fanIn + fanOut > 0 ? Number((fanOut / (fanIn + fanOut)).toFixed(2)) : 0
    return {
      id: raw.id,
      name: raw.component.name,
      title: raw.component.title,
      layer: raw.layer,
      storyFile: raw.component.storyFile,
      componentFile: raw.component.componentFile,
      ...(raw.component.source ? { source: raw.component.source } : {}),
      uses: raw.uses,
      usedBy,
      fanIn,
      fanOut,
      instability,
      dsCoverageRatio: raw.dsCoverageRatio,
      conditionalBranches: raw.conditionalBranches,
      skeleton: raw.skeleton,
      style: raw.style,
      smells: raw.smells
    }
  })

  const layerInversions: Array<LayerInversion> = []
  for (const node of nodes) {
    if (node.layer === "Unknown" || node.layer === "Examples") {
      continue
    }
    const fromRank = LAYER_RANK[node.layer]
    for (const depId of node.uses) {
      const target = nodeById.get(depId)
      if (!target || target.layer === "Unknown") {
        continue
      }
      const toRank = LAYER_RANK[target.layer]
      if (fromRank < toRank) {
        layerInversions.push({
          from: node.title,
          fromLayer: node.layer,
          to: target.component.title,
          toLayer: target.layer,
          message: `${node.title} (${node.layer}) imports ${target.component.title} (${target.layer}) — lower layers must not depend on higher layers.`
        })
      }
    }
  }

  const adjacency = new Map<string, ReadonlyArray<string>>(nodes.map((n) => [n.id, n.uses]))
  const cycles = findTarjanCycles(adjacency)

  const orphans = nodes
    .filter(
      (n) =>
        !n.source &&
        (n.layer === "Primitives" || n.layer === "Components") &&
        n.fanIn === 0
    )
    .map((n) => ({ id: n.id, name: n.name, title: n.title, layer: n.layer }))

  const repeatedMotifs = mineClosedRepeatedMotifs(nodes)
  const smells = nodes.flatMap((n) => n.smells)

  return {
    rootDir,
    totalComponents: nodes.length,
    nodes,
    layerInversions,
    cycles,
    orphans,
    repeatedMotifs,
    smells
  }
}

export function formatCompositionGraphPlain(graph: CompositionGraph): string {
  const lines: Array<string> = [
    `Composition Graph (${graph.totalComponents} components)`,
    ""
  ]
  for (const node of graph.nodes) {
    const src = node.source ? ` [${node.source.label}]` : ""
    const deps = node.uses.length > 0 ? ` → uses: ${node.uses.join(", ")}` : ""
    const coverage = node.dsCoverageRatio === null ? "n/a" : `${Math.round(node.dsCoverageRatio * 100)}%`
    lines.push(
      `• ${node.title}${src} (fanIn=${node.fanIn}, fanOut=${node.fanOut}, dsCoverage=${coverage})${deps}`
    )
  }
  if (graph.layerInversions.length > 0) {
    lines.push("", "Layer inversions:")
    for (const inv of graph.layerInversions) {
      lines.push(`  ✗ ${inv.message}`)
    }
  }
  if (graph.cycles.length > 0) {
    lines.push("", "Circular dependencies:")
    for (const cycle of graph.cycles) {
      lines.push(`  ✗ ${cycle.join(" ↔ ")}`)
    }
  }
  if (graph.repeatedMotifs.length > 0) {
    lines.push("", "Repeated JSX motifs (extraction candidates):")
    for (const motif of graph.repeatedMotifs.slice(0, 10)) {
      lines.push(
        `  • ${motif.signature} (${motif.nodeCount} nodes) in ${motif.occurrences.map((o) => o.component).join(", ")}`
      )
    }
  }
  if (graph.smells.length > 0) {
    lines.push("", "Composition smells:")
    for (const smell of graph.smells) {
      lines.push(`  ! [${smell.code}] ${smell.message}`)
    }
  }
  return `${lines.join("\n")}\n`
}
