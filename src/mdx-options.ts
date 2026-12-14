import rehypeShiki from "@shikijs/rehype"
import type { RehypeShikiOptions } from "@shikijs/rehype"
import type { CompileOptions } from "@mdx-js/mdx"
import { createCssVariablesTheme } from "shiki"
import remarkFrontmatter from "remark-frontmatter"
import remarkMdxFrontmatter from "remark-mdx-frontmatter"

type Position = { start: { offset?: number }; end: { offset?: number } }
type MdastNode = {
  type: string
  name?: string | null
  lang?: string
  value?: string
  position?: Position
  children?: Array<MdastNode>
}

/** The MDX components bench shows a good and a bad example with. */
export const EXAMPLE_COMPONENTS = ["Do", "Dont"] as const

const dedent = (text: string): string => {
  const lines = text.replace(/^\n+|\s+$/g, "").split("\n")
  const indent = Math.min(
    ...lines.filter((line) => line.trim()).map((line) => /^\s*/.exec(line)?.[0].length ?? 0)
  )
  return lines.map((line) => line.slice(indent)).join("\n")
}

/**
 * <Do> and <Dont> hold live JSX. Bench draws it and shows its source under it, so this moves the
 * JSX into an <Example> and adds the same text as a tsx code block for the highlighter.
 */
function remarkExamples() {
  return (tree: MdastNode, file: { value: unknown }) => {
    const source = String(file.value)
    const visit = (node: MdastNode): void => {
      const children = node.children ?? []
      const first = children[0]?.position?.start.offset
      const last = children.at(-1)?.position?.end.offset
      if (
        node.type === "mdxJsxFlowElement" &&
        EXAMPLE_COMPONENTS.some((name) => name === node.name) &&
        first !== undefined &&
        last !== undefined
      ) {
        node.children = [
          { type: "mdxJsxFlowElement", name: "Example", children },
          {
            type: "code",
            lang: "tsx",
            value: dedent(source.slice(source.lastIndexOf("\n", first) + 1, last))
          }
        ]
        return
      }
      children.forEach(visit)
    }
    visit(tree)
  }
}

export const mdxOptions = {
  remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkExamples]
}

// Code colours come from CSS variables, which the viewer sets from the page's own tokens for light and dark.
const theme = createCssVariablesTheme({ name: "bench", variablePrefix: "--bench-code-", fontStyle: true })

/** What the viewer compiles a doc page with: the checks' options plus code highlighting. */
export const pageMdxOptions: CompileOptions = {
  ...mdxOptions,
  rehypePlugins: [
    [
      rehypeShiki,
      { theme, langs: ["tsx", "ts", "jsx", "js", "css", "html", "json", "bash"] } satisfies RehypeShikiOptions
    ]
  ]
}
