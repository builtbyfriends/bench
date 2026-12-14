export declare const DEFAULT_DISCOVERABILITY_MODEL = "deepseek/deepseek-v4-flash";
export declare const DEFAULT_AI_GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";
export type DiscoverabilityCategory = "exact-match" | "synonym-match" | "sibling-disambiguation" | "compound-composition" | "state-contract" | "out-of-catalog";
export type DiscoverabilityScenario = {
    id: string;
    category: DiscoverabilityCategory;
    prompt: string;
    expectedImports?: ReadonlyArray<string> | undefined;
    anyOfImports?: ReadonlyArray<ReadonlyArray<string>> | undefined;
    forbiddenImports?: ReadonlyArray<string> | undefined;
    forbiddenHtml?: ReadonlyArray<string> | undefined;
    requiredProps?: ReadonlyArray<string> | undefined;
    forbiddenProps?: ReadonlyArray<string> | undefined;
    forbidHardcodedColors?: boolean | undefined;
    fixtureOutput?: string | undefined;
    baselineFixtureOutput?: string | undefined;
};
export type DiscoverabilityScore = {
    scenarioId: string;
    category: DiscoverabilityCategory;
    passed: boolean;
    importedSymbols: ReadonlyArray<string>;
    jsxProps: ReadonlyArray<string>;
    missingExpected: ReadonlyArray<string>;
    missingAnyOf: ReadonlyArray<ReadonlyArray<string>>;
    usedForbiddenImports: ReadonlyArray<string>;
    hallucinatedImports: ReadonlyArray<string>;
    usedForbiddenHtml: ReadonlyArray<string>;
    missingRequiredProps: ReadonlyArray<string>;
    usedForbiddenProps: ReadonlyArray<string>;
    hardcodedColors: ReadonlyArray<string>;
    toolCalls: number;
    tokens: number;
};
export type DiscoverabilityRunSummary = {
    model: string;
    mode: "live" | "offline";
    total: number;
    passed: number;
    failed: number;
    passRate: number;
    totalToolCalls: number;
    totalTokens: number;
    results: ReadonlyArray<DiscoverabilityScore>;
    baseline?: {
        passed: number;
        failed: number;
        passRate: number;
        totalTokens: number;
        results: ReadonlyArray<DiscoverabilityScore>;
    };
};
export type RunDiscoverabilityOptions = {
    rootDir: string;
    scenarios: ReadonlyArray<DiscoverabilityScenario>;
    packageName?: string | undefined;
    model?: string | undefined;
    gatewayUrl?: string | undefined;
    apiKey?: string | undefined;
    offline?: boolean | undefined;
    ab?: boolean | undefined;
    maxToolTurns?: number | undefined;
};
export declare function loadDiscoverabilityScenarios(filePath: string): ReadonlyArray<DiscoverabilityScenario>;
export declare function extractImportedSymbols(output: string, packageName?: string): ReadonlyArray<string>;
export declare function extractJsxProps(output: string): ReadonlyArray<string>;
export declare function scoreDiscoverabilityOutput(scenario: DiscoverabilityScenario, output: string, knownSymbols: ReadonlySet<string>, options: {
    packageName?: string | undefined;
    toolCalls: number;
    tokens: number;
}): DiscoverabilityScore;
export declare function runDiscoverabilityEval(options: RunDiscoverabilityOptions): Promise<DiscoverabilityRunSummary>;
export declare function renderDiscoverabilityMarkdown(summary: DiscoverabilityRunSummary): string;
//# sourceMappingURL=discoverability-eval.d.ts.map