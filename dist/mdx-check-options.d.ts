import remarkFrontmatter from "remark-frontmatter";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
/** Lightweight MDX options for `bench check-docs` without loading Shiki syntax highlighting. */
export declare const mdxCheckOptions: {
    remarkPlugins: (import("unified").Plugin<[remarkMdxFrontmatter.Options?], import("mdast").Root> | typeof remarkFrontmatter)[];
};
//# sourceMappingURL=mdx-check-options.d.ts.map