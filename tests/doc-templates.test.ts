import { describe, expect, it } from "bun:test"
import { validateComponentDoc } from "../src/doc-templates.ts"

const doc = (body: string) =>
  [
    "---",
    'title: "Components/Button"',
    'component: "Button"',
    "---",
    "",
    "# Button",
    "",
    "Run an action, show that it's working, and keep it reachable when disabled.",
    "",
    "<Playground />",
    "",
    body
  ].join("\n")

const good = [
  "## Installation",
  "",
  "```bash",
  "npm install @example/ui",
  "```",
  "",
  "## Composition",
  "",
  "Pairs a text label with an optional leading Spinner when loading is set.",
  "",
  "## Usage",
  "",
  "```tsx",
  'import { Button } from "@example/ui"',
  "",
  "function SaveButton() {",
  '  return <Button variant="solid">Save</Button>',
  "}",
  "```",
  "",
  "## Variants",
  "",
  "Choose solid, secondary, ghost, or destructive to match the action's weight.",
  "",
  '<Story id="components-button--overview" />',
  "",
  "## Styling",
  "",
  "Style states with `data-variant`, `data-size`, and `:focus-visible`.",
  "",
  "## Data Attributes",
  "",
  "### Button",
  "`[data-slot=\"button\"]`",
  "",
  "- `data-variant`: Visual variant (`solid`, `secondary`, `ghost`, `destructive`).",
  "",
  "## API Reference",
  "",
  "Button accepts native button props and the options listed above.",
  "",
  "## Accessibility",
  "",
  "A real button, so Enter and Space work and focus shows the ring."
].join("\n")

const ids = new Set(["components-button--overview", "components-button--sizes"])
const codes = (content: string, storyIds: ReadonlyArray<string> = ["components-button--overview"]) =>
  validateComponentDoc("Button.mdx", content, ids, storyIds).issues.map((issue) => issue.code)

describe("validateComponentDoc for MDX (ui-sdk format + top Playground)", () => {
  it("passes a doc that follows ui-sdk's exact doc format with <Playground /> at the top", () => {
    expect(codes(doc(good))).toEqual([])
  })

  it("flags sections out of order and stray unknown sections outside the Usage..Styling feature slot", () => {
    const strayBeforeUsage = good.replace("## Composition", "## Notes\n\nExtra.\n\n## Composition")
    expect(codes(doc(strayBeforeUsage))).toContain("UNKNOWN_SECTION")

    const extraAfter = `${good}\n\n## Migration Notes\n\nUpgrade callers from the legacy button wrapper.`
    expect(codes(doc(extraAfter))).toEqual([])

    const reordered = doc(
      good
        .replace(/## Accessibility[\s\S]*$/, "")
        .replace("## Installation", "## Accessibility\n\nA real button, so Enter and Space work.\n\n## Installation")
    )
    expect(codes(reordered)).toContain("SECTION_ORDER")
  })

  it("flags MDX that doesn't compile", () => {
    expect(codes(doc(`${good}\n\n<Story id="components-button--overview">`))).toContain("MDX_COMPILE_ERROR")
  })

  it("allows <Playground /> at the top of the doc and flags it below sections", () => {
    expect(codes(doc(good))).toEqual([])
    const withBottomPlayground = doc(`${good}\n\n<Playground />`)
    expect(codes(withBottomPlayground)).toEqual(["STORY_PLACEMENT"])
  })

  it("flags arbitrary HTML markup outside Bench components", () => {
    const panel = good.replace(
      "## Accessibility\n",
      '## Accessibility\n\n<div className="panel">Extra card</div>\n'
    )
    expect(codes(doc(panel))).toEqual(["MDX_EXTRA_MARKUP"])
    expect(codes(doc(`export const card = 1;\n\n${good}`))).toContain("MDX_EXTRA_MARKUP")
    expect(codes(doc(`import { Button } from "./button";\n\n${good}`))).toEqual([])
  })

  it("flags code blocks that repeat the composition tree in Composition", () => {
    const tree = good.replace(
      "Pairs a text label",
      "```text\nButton\n└── Spinner\n```\n\nPairs a text label"
    )
    expect(codes(doc(tree))).toEqual(["REPEATS_PAGE"])
  })

  it("enforces the Tokens / Primitives / Components / Blocks (+ optional Examples) design split on frontmatter titles", () => {
    const invalid = doc(good).replace('title: "Components/Button"', 'title: "Overlays/Button"')
    expect(codes(invalid)).toEqual(["INVALID_CATEGORY"])
    const validPrimitive = doc(good).replace('title: "Components/Button"', 'title: "Primitives/Button"')
    expect(codes(validPrimitive)).toEqual([])
    const validBlock = doc(good).replace('title: "Components/Button"', 'title: "Blocks/Action Bar"')
    expect(codes(validBlock)).toEqual([])
    const validExample = doc(good).replace('title: "Components/Button"', 'title: "Examples/Settings Page"')
    expect(codes(validExample)).toEqual([])
  })
})
