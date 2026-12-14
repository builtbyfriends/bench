import { createAgent, registerTools } from "@ui-sdk/react/agent";
export const benchAgent = createAgent();
export function connectBenchWebMcp() {
    if (typeof window !== "undefined") {
        window.__BENCH_AGENT__ = benchAgent;
    }
    return registerTools(benchAgent, { allow: () => true });
}
//# sourceMappingURL=agent.js.map