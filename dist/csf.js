import { createElement } from "react";
export const STORY_SYMBOL = Symbol.for("bench.csf4.story");
export const META_SYMBOL = Symbol.for("bench.csf4.meta");
export const PREVIEW_SYMBOL = Symbol.for("bench.csf4.preview");
export function defineMain(config) {
    return config;
}
function mergeParameters(base, next) {
    if (!base && !next) {
        return {};
    }
    const merged = { ...base, ...next };
    if (base?.docs || next?.docs) {
        merged.docs = { ...base?.docs, ...next?.docs };
    }
    return merged;
}
function mergeTags(...lists) {
    const seen = new Set();
    for (const list of lists) {
        if (!list) {
            continue;
        }
        for (const tag of list) {
            seen.add(tag);
        }
    }
    return [...seen];
}
function createTargetElement(component, args) {
    const Target = component;
    return createElement(Target, args);
}
function renderComposed(composed, overrideProps) {
    const mergedArgs = { ...composed.args, ...overrideProps };
    const context = {
        args: mergedArgs,
        parameters: composed.parameters,
        title: composed.title,
        name: composed.name,
        tags: composed.tags
    };
    const baseRender = (argsOverride) => {
        const finalArgs = argsOverride ? { ...mergedArgs, ...argsOverride } : mergedArgs;
        if (composed.render) {
            return composed.render(finalArgs, { ...context, args: finalArgs });
        }
        if (composed.component) {
            return createTargetElement(composed.component, finalArgs);
        }
        return createElement("div", null, "Story has neither a component nor a render function.");
    };
    let wrapped = baseRender;
    for (const decorator of composed.decorators) {
        const inner = wrapped;
        wrapped = (argsOverride) => {
            const nextArgs = argsOverride ? { ...mergedArgs, ...argsOverride } : mergedArgs;
            return decorator(() => inner(nextArgs), { ...context, args: nextArgs });
        };
    }
    return wrapped(mergedArgs);
}
function createStoryObject(composed, input) {
    const StoryComponent = (overrideProps) => renderComposed(composed, overrideProps);
    const extend = (overrides) => {
        const nextComposed = {
            title: composed.title,
            name: overrides.name ?? composed.name,
            component: composed.component,
            args: { ...composed.args, ...overrides.args },
            decorators: [...(overrides.decorators ?? []), ...composed.decorators],
            parameters: mergeParameters(composed.parameters, overrides.parameters),
            tags: mergeTags(composed.tags, overrides.tags),
            render: overrides.render ?? composed.render,
            play: overrides.play ?? composed.play
        };
        return createStoryObject(nextComposed, overrides);
    };
    const run = async (canvasElement) => {
        if (!composed.play) {
            return;
        }
        const target = canvasElement ?? document.body;
        await composed.play({
            args: composed.args,
            parameters: composed.parameters,
            title: composed.title,
            name: composed.name,
            tags: composed.tags,
            canvasElement: target
        });
    };
    return {
        [STORY_SYMBOL]: true,
        input,
        composed,
        Component: StoryComponent,
        extend,
        run
    };
}
export function definePreview(previewInput = {}) {
    const buildMeta = (metaInput) => {
        const story = (storyInput = {}) => {
            const previewDecorators = (previewInput.decorators ?? []).map((decorator) => (storyFn, context) => decorator(() => storyFn(), {
                ...context,
                args: (previewInput.args ?? {})
            }));
            const metaDecorators = metaInput.decorators ?? [];
            const storyDecorators = storyInput.decorators ?? [];
            const previewArgs = (previewInput.args ?? {});
            const composed = {
                title: metaInput.title,
                name: storyInput.name,
                component: metaInput.component,
                args: {
                    ...previewArgs,
                    ...metaInput.args,
                    ...storyInput.args
                },
                decorators: [...storyDecorators, ...metaDecorators, ...previewDecorators],
                parameters: mergeParameters(mergeParameters(previewInput.parameters, metaInput.parameters), storyInput.parameters),
                tags: mergeTags(previewInput.tags, metaInput.tags, storyInput.tags),
                render: storyInput.render ?? metaInput.render,
                play: storyInput.play
            };
            return createStoryObject(composed, storyInput);
        };
        return {
            [META_SYMBOL]: true,
            input: metaInput,
            story
        };
    };
    return {
        [PREVIEW_SYMBOL]: true,
        input: previewInput,
        meta: buildMeta,
        type: () => ({
            meta: buildMeta
        })
    };
}
function isCallableStory(value) {
    return Boolean(value && "call" in value && "apply" in value);
}
export function isCsfStory(candidate) {
    return Boolean(candidate && !isCallableStory(candidate) && STORY_SYMBOL in candidate && candidate[STORY_SYMBOL]);
}
function wrapWithDecorators(baseRender, decorators, context) {
    return decorators.reduce((inner, decorator) => () => decorator(inner, context), baseRender);
}
function isObjectRecord(value) {
    return Boolean(value && !isCallableStory(value) && !isCsfStory(value));
}
function resolveCsf3Object(storyObj, meta, exportName, globalDecorators) {
    const args = { ...meta.args, ...storyObj.args };
    const parameters = mergeParameters(meta.parameters, storyObj.parameters);
    const tags = mergeTags(meta.tags, storyObj.tags);
    const name = storyObj.name ?? exportName;
    const context = { args, parameters, title: meta.title, name, tags };
    const renderFn = storyObj.render ?? meta.render;
    const baseRender = () => {
        if (renderFn) {
            return renderFn(args, context);
        }
        if (meta.component) {
            return createElement(meta.component, args);
        }
        return createElement("div", { "data-bench-empty": "true" }, "No component or render function provided.");
    };
    const decorators = [
        ...(storyObj.decorators ?? []),
        ...(meta.decorators ?? []),
        ...globalDecorators
    ];
    return {
        Component: wrapWithDecorators(baseRender, decorators, context),
        parameters,
        title: meta.title,
        name,
        tags
    };
}
export function resolveStoryExport(mod, exportName, globalDecorators = []) {
    const exported = mod[exportName];
    if (!exported) {
        return null;
    }
    if (isCsfStory(exported)) {
        const name = exported.composed.name ?? exportName;
        const context = {
            args: {},
            parameters: exported.composed.parameters,
            title: exported.composed.title,
            name,
            tags: exported.composed.tags
        };
        const Component = globalDecorators.length > 0
            ? wrapWithDecorators(() => createElement(exported.Component), globalDecorators, context)
            : exported.Component;
        return {
            Component,
            parameters: exported.composed.parameters,
            title: exported.composed.title,
            name,
            tags: exported.composed.tags
        };
    }
    const defaultExport = mod.default;
    const meta = isObjectRecord(defaultExport) ? defaultExport : {};
    if (isCallableStory(exported)) {
        const parameters = meta.parameters ?? {};
        const tags = meta.tags ?? [];
        const args = { ...meta.args };
        const context = { args, parameters, title: meta.title, name: exportName, tags };
        const decorators = [...(meta.decorators ?? []), ...globalDecorators];
        return {
            Component: wrapWithDecorators(() => exported(args, context), decorators, context),
            parameters,
            title: meta.title,
            name: exportName,
            tags
        };
    }
    if (!isObjectRecord(exported)) {
        return null;
    }
    return resolveCsf3Object(exported, meta, exportName, globalDecorators);
}
function isPlainRecord(value) {
    return typeof value === "object" && value !== null;
}
function asDecorators(value) {
    if (typeof value === "function") {
        return [value];
    }
    if (Array.isArray(value)) {
        return value.filter((item) => typeof item === "function");
    }
    return [];
}
function firstStoryInfo(mod) {
    const entries = Object.entries(mod).filter(([key]) => key !== "default");
    const preferred = entries.find(([key]) => /^(?:default|overview)$/i.test(key)) ?? entries[0];
    if (!preferred) {
        return { args: {} };
    }
    const [exportName, rawValue] = preferred;
    const value = rawValue;
    if (isPlainRecord(value)) {
        const composed = value.composed;
        if (isPlainRecord(composed)) {
            return {
                args: isPlainRecord(composed.args) ? { ...composed.args } : {},
                render: typeof composed.render === "function" ? composed.render : undefined,
                decorators: asDecorators(composed.decorators),
                title: typeof composed.title === "string" ? composed.title : undefined,
                name: typeof composed.name === "string" ? composed.name : exportName,
                parameters: isPlainRecord(composed.parameters) ? composed.parameters : undefined,
                tags: Array.isArray(composed.tags) ? composed.tags : undefined
            };
        }
        return {
            args: isPlainRecord(value.args) ? { ...value.args } : {},
            render: typeof value.render === "function" ? value.render : undefined,
            decorators: asDecorators(value.decorators),
            name: typeof value.name === "string" ? value.name : exportName
        };
    }
    return { args: {} };
}
/** The component a story file's meta names, with the meta/default-story args as its starting props, for bench's live playground. */
export function resolvePlaygroundTarget(mod) {
    const rawMeta = mod.default;
    if (!isPlainRecord(rawMeta)) {
        return null;
    }
    const meta = META_SYMBOL in rawMeta && isPlainRecord(rawMeta.input) ? rawMeta.input : rawMeta;
    const component = meta.component;
    if (typeof component !== "function") {
        return null;
    }
    const metaArgs = isPlainRecord(meta.args) ? meta.args : {};
    const story = firstStoryInfo(mod);
    const mergedArgs = { ...metaArgs, ...story.args };
    const metaDecorators = asDecorators(meta.decorators);
    const storyDecorators = story.decorators ?? [];
    const combinedDecorators = [...new Set([...storyDecorators, ...metaDecorators])];
    const renderFn = story.render ??
        (typeof meta.render === "function" ? meta.render : undefined);
    // When a story supplies a custom `render(args)` (e.g. wrapping children/icons/slots for compound blocks),
    // use it so Playground renders a real preview and live prop controls still flow through `args`.
    if (renderFn && (renderFn.length >= 1 || mergedArgs.children === undefined)) {
        const title = story.title ?? (typeof meta.title === "string" ? meta.title : "");
        const name = story.name ?? "Default";
        const parameters = story.parameters ?? {};
        const tags = story.tags ?? [];
        const RenderWrapper = (liveArgs) => renderFn(liveArgs, { args: liveArgs, parameters, title, name, tags });
        return {
            component: RenderWrapper,
            args: mergedArgs,
            ...(combinedDecorators.length > 0 ? { decorators: combinedDecorators } : {})
        };
    }
    return {
        component: component,
        args: mergedArgs,
        ...(combinedDecorators.length > 0 ? { decorators: combinedDecorators } : {})
    };
}
//# sourceMappingURL=csf.js.map