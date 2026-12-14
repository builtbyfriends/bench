export type CliResult = {
    exitCode: 0 | 1;
    stdout: string;
    stderr: string;
};
type VerifyBatchItem = {
    storyId: string;
    passed: boolean;
    rendered: boolean;
    reasons?: ReadonlyArray<string>;
};
type DocPageVerifyFailure = {
    slug: string;
    playgroundEmpty: boolean;
    reasons: ReadonlyArray<string>;
};
type VerifyBatchSummary = {
    all: boolean;
    changed: boolean;
    base?: string | undefined;
    verified: number;
    passed: number;
    failed: number;
    notRendering: number;
    results: ReadonlyArray<VerifyBatchItem>;
    failures: ReadonlyArray<VerifyBatchItem>;
    docPagesChecked?: number | undefined;
    docPageFailures?: ReadonlyArray<DocPageVerifyFailure> | undefined;
};
export declare function formatVerifyBatchPlain(summary: VerifyBatchSummary, responsive: boolean): string;
export declare function runCli(argv: ReadonlyArray<string>): Promise<CliResult>;
export {};
//# sourceMappingURL=cli-commands.d.ts.map