import type { DocFormat } from "./agent-docs.ts";
import type { ComponentEntry, ComponentManifest } from "./manifest.ts";
export declare const REQUIRED_DOC_SECTIONS: readonly ["Purpose", "When Not to Use", "Do / Don't", "Accessibility"];
export { BENCH_LAYERS, MDX_DOC_SECTIONS } from "./doc-sections.ts";
export type { BenchLayer } from "./doc-sections.ts";
export declare function isValidLayerTitle(title: string): boolean;
export type DocIssueCode = "MISSING_DOC" | "MISSING_FRONTMATTER" | "MISSING_SECTION" | "EMPTY_SECTION" | "UNFILLED_PLACEHOLDER" | "MISSING_DO_DONT" | "REPEATS_PAGE" | "SLOP_PHRASE" | "CODE_ELLIPSIS_STUB" | "UNKNOWN_STORY_REF" | "SECTION_ORDER" | "UNKNOWN_SECTION" | "MDX_COMPILE_ERROR" | "MDX_EXTRA_MARKUP" | "STORY_PLACEMENT" | "MISSING_STORY_ARGS" | "INVALID_CATEGORY";
export type DocValidationIssue = {
    file: string;
    code: DocIssueCode;
    message: string;
    fix: string;
    section?: string;
};
export type DocValidationResult = {
    ok: boolean;
    file: string;
    issues: ReadonlyArray<DocValidationIssue>;
};
export type ProjectDocsCheckResult = {
    ok: boolean;
    totalComponents: number;
    checkedDocs: number;
    failedDocs: number;
    issues: ReadonlyArray<DocValidationIssue>;
};
export type TemplateOptions = {
    name: string;
    title?: string | undefined;
    importSpecifier?: string | undefined;
    storyIds?: ReadonlyArray<string> | undefined;
    format?: DocFormat | undefined;
    parts?: ReadonlyArray<string> | undefined;
};
export type ScaffoldOptions = {
    name: string;
    title?: string | undefined;
    dir?: string | undefined;
    format?: DocFormat | undefined;
    withStory?: boolean | undefined;
    force?: boolean | undefined;
};
export type ScaffoldResult = {
    docFile: string;
    storyFile?: string | undefined;
    format: DocFormat;
    requiredSections: ReadonlyArray<string>;
};
export declare function renderComponentDocTemplate(options: TemplateOptions): string;
export declare function renderStoryTemplate(name: string, title: string): string;
export declare function scaffoldComponentDocs(rootDir: string, options: ScaffoldOptions): ScaffoldResult;
export declare function validateComponentDoc(file: string, content: string, knownStoryIds?: ReadonlySet<string>, _componentStoryIds?: ReadonlyArray<string>): DocValidationResult;
export declare function resolveDocForComponent(rootDir: string, component: ComponentEntry, docsDir?: string): string | undefined;
export type CheckProjectDocsOptions = {
    docsDir?: string | undefined;
    allowMissing?: boolean | undefined;
    requireDocs?: boolean | ReadonlyArray<string> | undefined;
};
export declare function checkProjectDocs(rootDir: string, manifest: ComponentManifest, options?: CheckProjectDocsOptions): ProjectDocsCheckResult;
//# sourceMappingURL=doc-templates.d.ts.map