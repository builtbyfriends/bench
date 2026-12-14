# Working on Bench (`builtbyfriends/bench`)

Read [llms.txt](./llms.txt) for a compact map of commands, modules, and exports.

## Principles

- **Agent-first CLI**: Default to structured JSON (`{ ok: true, data }` / `{ ok: false, error: { code, message, suggestions } }`) on `stdout`, diagnostics on `stderr`, and strict non-zero exit codes on failure. Zero interactive prompts.
- **Standalone design system**: Bench's viewer chrome uses `@ui-sdk/react` and its own neutral OKLCH theme (`src/viewer/theme.css`, `src/viewer/viewer.css`), isolated via `@layer ui-sdk, bench` and `@scope ([data-bench-chrome]) to ([data-bench-stage])` so host app / story CSS never collides with Bench chrome.
- **WebMCP / Agent-ready UI**: Every viewer control must be a `@ui-sdk/react` component with a clear accessible name and state flowing through change callbacks. Keep `tests/agent-first.test.tsx` passing (`benchAgent.snapshot()` + `benchAgent.act()`).
- **Zero-config by default**: `bench dev` and `bench build` must work with zero config files, while honoring optional `bench.config.ts` and `bench.setup.tsx`.

## Commands

- Install: `bun install`
- Typecheck: `bun run typecheck`
- Test: `bun run test`
- Run CLI locally: `bun src/cli.ts --help`
