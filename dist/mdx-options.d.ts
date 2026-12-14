import type { CompileOptions } from "@mdx-js/mdx";
import remarkFrontmatter from "remark-frontmatter";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
type Position = {
    start: {
        offset?: number;
    };
    end: {
        offset?: number;
    };
};
type MdastNode = {
    type: string;
    name?: string | null;
    lang?: string;
    value?: string;
    position?: Position;
    children?: Array<MdastNode>;
};
/** The MDX components bench shows a good and a bad example with. */
export declare const EXAMPLE_COMPONENTS: readonly ["Do", "Dont"];
/**
 * <Do> and <Dont> hold live JSX. Bench draws it and shows its source under it, so this moves the
 * JSX into an <Example> and adds the same text as a tsx code block for the highlighter.
 */
declare function remarkExamples(): (tree: MdastNode, file: {
    value: unknown;
}) => void;
export declare const mdxOptions: {
    remarkPlugins: (import("unified").Plugin<[remarkMdxFrontmatter.Options?], import("mdast").Root> | typeof remarkFrontmatter | typeof remarkExamples)[];
};
/** What the viewer compiles a doc page with: the checks' options plus zero-dep code highlighting. */
export declare const pageMdxOptions: CompileOptions;
export {};
//# sourceMappingURL=mdx-options.d.ts.map