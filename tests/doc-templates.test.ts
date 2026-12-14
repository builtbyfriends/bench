import { describe, expect, it } from "vitest"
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
    '<Story id="components-button--overview" />',
    "",
    body
  ].join("\n")

const good = [
  "## Purpose",
  "",
  "Runs one action when pressed, like saving a form.",
  "",
  "## When Not to Use",
  "",
  "For navigation use a link, which keeps middle-click working.",
  "",
  "## Composition",
  "",
  "The icon comes before the text, and the text hides when there's no room.",
  "",
  "## Do / Don't",
  "",
  '<Do caption="use one primary button for the main action.">',
  "  <ui-button><button>Save</button></ui-button>",
  "</Do>",
  "",
  '<Dont caption="make every action primary.">',
  "  <div>Save</div>",
  "</Dont>",
  "",
  "## Accessibility",
  "",
  "A real button, so Enter and Space work and focus shows the ring."
].join("\n")

const ids = new Set(["components-button--overview", "components-button--sizes"])
const codes = (content: string, storyIds: ReadonlyArray<string> = ["components-button--overview"]) =>
  validateComponentDoc("Button.mdx", content, ids, storyIds).issues.map((issue) => issue.code)

describe("validateComponentDoc for MDX", () => {
  it("passes a doc that follows the template", () => {
    expect(codes(doc(good))).toEqual([])
  })

  it("flags sections out of order and unknown sections inserted before required sections finish, while allowing extra sections after", () => {
    const swapped = good.replace("## When Not to Use", "## Notes\n\nExtra.\n\n## When Not to Use")
    expect(codes(doc(swapped))).toContain("UNKNOWN_SECTION")
    const extraAfter = `${good}\n\n## Migration Notes\n\nUpgrade callers from the legacy button wrapper.`
    expect(codes(doc(extraAfter))).toEqual([])
    const reordered = doc(
      good
        .replace(/## Accessibility[\s\S]*$/, "")
        .replace("## Purpose", "## Accessibility\n\nA real button, so Enter and Space work.\n\n## Purpose")
    )
    expect(codes(reordered)).toContain("SECTION_ORDER")
  })

  it("doesn't need the stories embedded, since bench leads the page with them", () => {
    expect(
      codes(doc(good).replace('<Story id="components-button--overview" />', ""), [
        "components-button--overview",
        "components-button--sizes"
      ])
    ).toEqual([])
  })

  it("flags MDX that doesn't compile", () => {
    expect(codes(doc(`${good}\n\n<Story id="components-button--overview">`))).toContain("MDX_COMPILE_ERROR")
  })

  it("flags a story placed below the sections, since the component leads the page", () => {
    expect(
      codes(doc(`${good}\n\n<Story id="components-button--sizes" />`), [
        "components-button--overview",
        "components-button--sizes"
      ])
    ).toEqual(["STORY_PLACEMENT"])
  })

  it("flags markup other than <Story>, so a doc can't add its own panels", () => {
    const panel = good.replace(
      "## Accessibility\n",
      '## Accessibility\n\n<div className="panel">Extra card</div>\n'
    )
    expect(codes(doc(panel))).toEqual(["MDX_EXTRA_MARKUP"])
    expect(codes(doc(`export const card = 1;\n\n${good}`))).toContain("MDX_EXTRA_MARKUP")
    expect(codes(doc(`import { Button } from "./button";\n\n${good}`))).toEqual([])
  })

  it("flags code blocks that repeat anatomy in Composition without tripping on prose story words", () => {
    const tree = good.replace(
      "The icon comes before",
      "```text\nui-button\n└── button\n```\n\nThe icon comes before"
    )
    expect(codes(doc(tree))).toEqual(["REPEATS_PAGE"])
    const listed = good.replace(
      "Runs one action when pressed, like saving a form.",
      "Runs an action, in primary, ghost and accent kinds."
    )
    const stories = ["components-button--primary", "components-button--ghost", "components-button--accent"]
    const embeds = stories.map((id) => `<Story id="${id}" />`).join("\n\n")
    const listedDoc = doc(listed).replace('<Story id="components-button--overview" />', embeds)
    const known = new Set(stories)
    expect(
      validateComponentDoc("Button.mdx", listedDoc, known, stories).issues.map((issue) => issue.code)
    ).toEqual([])
  })

  it("wants a Do and a Dont example, not code blocks", () => {
    const fenced = good.replace(/<Do caption[\s\S]*<\/Dont>/, '```tsx title="Do"\n<Save />\n```')
    expect(codes(doc(fenced))).toEqual(["MISSING_DO_DONT", "REPEATS_PAGE"])
  })

  it("allows <Playground /> at the top of the doc and flags it below sections", () => {
    const withTopPlayground = doc(good).replace(
      '<Story id="components-button--overview" />',
      "<Playground />"
    )
    expect(codes(withTopPlayground)).toEqual([])

    const withBottomPlayground = doc(`${good}\n\n<Playground />`)
    expect(codes(withBottomPlayground)).toEqual(["STORY_PLACEMENT"])
  })
})
