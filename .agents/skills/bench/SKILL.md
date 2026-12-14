---
name: bench
description: Component workbench CLI and MCP workflow for discovering components, checking props/docs, running light/dark/responsive verification, and auditing design system usage. Use whenever working in a repo with `@builtbyfriends/bench` or `*.stories.tsx` files. Don't use for backend APIs or non-UI packages.
---

# Bench

Bench is an agent-first component workbench and CLI. All CLI commands default to structured JSON on `stdout` (`{ ok, data }` / `{ ok, error, suggestions }`) with non-zero exit codes on failure. Pass `--plain` only when a human reads the output.

## Fast Discovery

1. List components and story IDs: `bench list --md`
2. Search by capability or keyword: `bench search "<query>" --md`
3. Inspect one component's exact TypeScript props, slots, and stories: `bench show <ComponentName> --md`
4. Or fetch live from a running viewer: `GET /llms.txt`, `GET /manifest.json`, `GET /component/<slug>.md`

## Self-Healing Verification Loop

After editing any component or story:

1. Verify all git-affected stories in light & dark mode + mobile/desktop overflow:
   `bench verify --changed --responsive`
2. Verify a single story directly:
   `bench verify <story-id> --responsive`
3. Validate required component docs:
   `bench check-docs`
4. Audit app code for hardcoded hex colors or raw native controls bypassing the design system:
   `bench audit --path src`

Repeat until every command exits `0`.

## Running the Viewer

- Start dev server (zero-config, or reads `bench.config.ts` + `bench.setup.tsx`): `bench dev`
- Build static viewer + `manifest.json` + `llms.txt` + component Markdown: `bench build`
- Run `bench --help` or `bench <command> --help` for exact flags.
