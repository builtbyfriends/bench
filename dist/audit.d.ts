import type { BenchApiRules } from "./config.ts";
import type { ComponentManifest } from "./manifest.ts";
export type AuditRuleId = "hardcoded-hex-color" | "raw-native-control" | "private-data-slot" | "inline-layout-style" | "optional-required-prop" | "forbidden-prop";
export type AuditIssue = {
    file: string;
    line: number;
    rule: AuditRuleId;
    snippet: string;
    suggestion: string;
};
export type AuditReport = {
    rootDir: string;
    filesScanned: number;
    issueCount: number;
    issues: ReadonlyArray<AuditIssue>;
};
export declare function auditDesignSystemUsage(options: {
    rootDir: string;
    manifest: ComponentManifest;
    paths?: ReadonlyArray<string> | undefined;
    ignore?: ReadonlyArray<string> | undefined;
    packageName?: string | undefined;
    api?: BenchApiRules | undefined;
}): AuditReport;
export declare function renderAuditPlain(report: AuditReport): string;
//# sourceMappingURL=audit.d.ts.map