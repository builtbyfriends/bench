export declare const benchAgent: {
    snapshot: () => import("@ui-sdk/core/agent").AgentComponent[];
    act: (input: {
        steps: import("@ui-sdk/core/agent").AgentStep[];
    }, options?: {
        signal?: AbortSignal;
    }) => Promise<{
        appeared: import("@ui-sdk/core/agent").AgentComponent[];
        values: Record<string, unknown>;
        open?: import("@ui-sdk/core/agent").AgentComponent[] | undefined;
        steps: {
            step: number;
            ref: string;
            result?: unknown;
            warning?: string;
            changes?: import("@ui-sdk/core/agent").AgentChange[];
            gone?: string[];
        }[];
        error?: {
            step: number;
            message: string;
        } | undefined;
        ok: boolean;
    }>;
    query: (input: {
        text?: string;
        within?: string;
        kind?: string;
        closed?: boolean;
        from?: number;
    }) => Promise<import("@ui-sdk/core/agent").AgentComponent[] | {
        error: string;
    }>;
    subscribe: (listener: (change: import("@ui-sdk/core/agent").ObservedChange) => void) => () => void;
    tools: ({
        name: string;
        description: string;
        inputSchema: {
            type: string;
            properties: {
                steps: {
                    type: string;
                    items: {
                        type: string;
                        properties: {
                            ref: {
                                type: string;
                            };
                            action: {
                                type: string;
                            };
                            args: {
                                type: string;
                                items: {};
                            };
                        };
                        required: string[];
                        additionalProperties: boolean;
                    };
                };
                text?: undefined;
                within?: undefined;
                kind?: undefined;
                closed?: undefined;
                from?: undefined;
            };
            required: string[];
            additionalProperties: boolean;
        };
    } | {
        name: string;
        description: string;
        inputSchema: {
            type: string;
            properties: {
                text: {
                    type: string;
                };
                within: {
                    type: string;
                };
                kind: {
                    type: string;
                };
                closed: {
                    type: string;
                };
                from: {
                    type: string;
                };
                steps?: undefined;
            };
            required?: undefined;
            additionalProperties?: undefined;
        };
    } | {
        name: string;
        description: string;
        inputSchema: {
            type: string;
            properties: {
                steps?: undefined;
                text?: undefined;
                within?: undefined;
                kind?: undefined;
                closed?: undefined;
                from?: undefined;
            };
            required?: undefined;
            additionalProperties?: undefined;
        };
    })[];
};
export declare function connectBenchWebMcp(): () => void;
//# sourceMappingURL=agent.d.ts.map