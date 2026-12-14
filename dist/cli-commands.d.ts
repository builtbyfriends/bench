export type CliResult = {
    exitCode: 0 | 1;
    stdout: string;
    stderr: string;
};
export declare function runCli(argv: ReadonlyArray<string>): Promise<CliResult>;
//# sourceMappingURL=cli-commands.d.ts.map