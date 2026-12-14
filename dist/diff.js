import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { buildManifest } from "./manifest.js";
function propSignature(prop) {
    return `${prop.required ? "" : "?"}${prop.type}`;
}
function diffComponentProps(before, after) {
    const beforeMap = new Map(before.props.map((prop) => [prop.name, prop]));
    const afterMap = new Map(after.props.map((prop) => [prop.name, prop]));
    const added = [];
    const removed = [];
    const changed = [];
    for (const [name, prop] of afterMap) {
        const prev = beforeMap.get(name);
        if (!prev) {
            added.push(prop);
        }
        else if (propSignature(prev) !== propSignature(prop)) {
            changed.push({
                name,
                before: propSignature(prev),
                after: propSignature(prop)
            });
        }
    }
    for (const [name, prop] of beforeMap) {
        if (!afterMap.has(name)) {
            removed.push(prop);
        }
    }
    if (added.length === 0 && removed.length === 0 && changed.length === 0) {
        return null;
    }
    return {
        component: after.name,
        storyFile: after.storyFile,
        added,
        removed,
        changed
    };
}
export function diffManifests(baseLabel, before, after) {
    const beforeComps = new Map(before.components.map((item) => [item.storyFile, item]));
    const afterComps = new Map(after.components.map((item) => [item.storyFile, item]));
    const beforeStoryIds = new Set(before.stories.map((story) => story.id));
    const afterStoryIds = new Set(after.stories.map((story) => story.id));
    const addedComponents = [];
    const removedComponents = [];
    const changedProps = [];
    for (const [file, comp] of afterComps) {
        const prev = beforeComps.get(file);
        if (!prev) {
            addedComponents.push(comp.title);
            continue;
        }
        const propDiff = diffComponentProps(prev, comp);
        if (propDiff) {
            changedProps.push(propDiff);
        }
    }
    for (const [file, comp] of beforeComps) {
        if (!afterComps.has(file)) {
            removedComponents.push(comp.title);
        }
    }
    const addedStories = [...afterStoryIds].filter((id) => !beforeStoryIds.has(id)).toSorted();
    const removedStories = [...beforeStoryIds].filter((id) => !afterStoryIds.has(id)).toSorted();
    return {
        base: baseLabel,
        addedComponents: addedComponents.toSorted(),
        removedComponents: removedComponents.toSorted(),
        addedStories,
        removedStories,
        changedProps
    };
}
export function diffAgainstGitBase(rootDir, baseRef = "HEAD") {
    const resolvedRoot = resolve(rootDir);
    const gitRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
        cwd: resolvedRoot,
        encoding: "utf8"
    }).trim();
    const relSubdir = relative(gitRoot, resolvedRoot);
    const tempDir = mkdtempSync(join(tmpdir(), "bench-diff-"));
    try {
        execFileSync("git", ["worktree", "add", "--detach", tempDir, baseRef], {
            cwd: gitRoot,
            stdio: "ignore"
        });
        const baseRoot = relSubdir ? join(tempDir, relSubdir) : tempDir;
        const before = buildManifest({ rootDir: baseRoot });
        const after = buildManifest({ rootDir: resolvedRoot });
        return diffManifests(baseRef, before, after);
    }
    finally {
        try {
            execFileSync("git", ["worktree", "remove", "--force", tempDir], {
                cwd: gitRoot,
                stdio: "ignore"
            });
        }
        catch {
            rmSync(tempDir, { recursive: true, force: true });
        }
    }
}
//# sourceMappingURL=diff.js.map