import type { ComponentManifest } from "./manifest.ts";
export type BenchSkillName = "bench" | "bench-categorize" | "bench-align";
export type SkillEvalScenario = {
    id: string;
    skill: BenchSkillName;
    prompt: string;
    /** For bench-categorize: expected canonical layer or "outside-bench". */
    expectedLayer?: "Tokens" | "Primitives" | "Components" | "Blocks" | "Examples" | "outside-bench" | undefined;
    /** Layers that must NOT be recommended as the destination. */
    forbiddenLayers?: ReadonlyArray<string> | undefined;
    /** For bench-align: expected alignment verdict. */
    expectedVerdict?: "merge-or-unify" | "extract-shared-composition" | "keep-separate-with-shared-primitive" | undefined;
    /** Require an explicit divergence / "Why NOT to merge" check in the response. */
    requireDivergenceCheck?: boolean | undefined;
    /** Disallow introducing mode/layout boolean flags in proposed TSX/types. */
    forbidBooleanFlags?: ReadonlyArray<string> | undefined;
    /** Run closed-world AST validation against the project manifest on proposed TSX. */
    validateAgainstManifest?: boolean | undefined;
    /** For bench API skill: props that must be declared required (not optional `?`) in proposed TS types. */
    requireNonOptionalProps?: ReadonlyArray<string> | undefined;
    /** For bench API skill: props that must not appear in proposed public primitive types. */
    forbidPublicProps?: ReadonlyArray<string> | undefined;
    /** Require meta.args in proposed story code. */
    requireMetaArgs?: boolean | undefined;
    /** Substrings (case-insensitive) that must appear in the final answer (e.g., discovered component names). */
    requireMentions?: ReadonlyArray<string> | undefined;
    /** Regex patterns (case-insensitive) that must match the final answer. */
    requirePatterns?: ReadonlyArray<string> | undefined;
    /** Regex patterns (case-insensitive) that must NOT match code blocks in the final answer. */
    forbidCodePatterns?: ReadonlyArray<string> | undefined;
    /** Write extracted labeled fenced files into a fresh `bench init` workspace and grade with `bench check`. */
    verifyWithBenchCheck?: boolean | undefined;
    /** Known-good output for deterministic --offline verification. */
    fixtureOutput?: string | undefined;
    /** Plausible bad output for baseline/negative testing. */
    baselineFixtureOutput?: string | undefined;
};
export type SkillEvalScore = {
    scenarioId: string;
    skill: BenchSkillName;
    passed: boolean;
    failures: ReadonlyArray<string>;
    toolCalls: number;
    toolsUsed: ReadonlyArray<string>;
    tokens: number;
    output: string;
};
export type SkillEvalSummary = {
    model: string;
    mode: "live" | "offline";
    skills: ReadonlyArray<BenchSkillName>;
    total: number;
    passed: number;
    failed: number;
    passRate: number;
    totalToolCalls: number;
    totalTokens: number;
    results: ReadonlyArray<SkillEvalScore>;
    baseline?: {
        passed: number;
        failed: number;
        passRate: number;
        totalTokens: number;
        results: ReadonlyArray<SkillEvalScore>;
    } | undefined;
};
export type RunSkillEvalOptions = {
    rootDir: string;
    scenarios: ReadonlyArray<SkillEvalScenario>;
    skillsDir?: string | undefined;
    packageName?: string | undefined;
    model?: string | undefined;
    gatewayUrl?: string | undefined;
    apiKey?: string | undefined;
    offline?: boolean | undefined;
    ab?: boolean | undefined;
    maxToolTurns?: number | undefined;
};
export declare function loadSkillEvalScenarios(filePath: string, skillFilter?: BenchSkillName | "all"): ReadonlyArray<SkillEvalScenario>;
export declare function loadSkillInstruction(skill: BenchSkillName, skillsDir?: string): string;
export declare function scoreSkillResponse(options: {
    rootDir: string;
    manifest: ComponentManifest;
    scenario: SkillEvalScenario;
    output: string;
    packageName?: string | undefined;
    toolCalls?: number | undefined;
    toolsUsed?: ReadonlyArray<string> | undefined;
    tokens?: number | undefined;
}): Promise<SkillEvalScore>;
export declare function runSkillEval(options: RunSkillEvalOptions): Promise<SkillEvalSummary>;
export declare function renderSkillEvalMarkdown(summary: SkillEvalSummary): string;
//# sourceMappingURL=skill-eval.d.ts.map