import remarkFrontmatter from "remark-frontmatter"
import remarkMdxFrontmatter from "remark-mdx-frontmatter"

/** Lightweight MDX options for `bench check-docs` without loading Shiki syntax highlighting. */
export const mdxCheckOptions = {
  remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter]
}
