# Bench (`@builtbyfriends/bench`)

An **agent-first**, zero-config CSF 4 component workbench, CLI, Vite plugin, WebMCP viewer, and MCP server built with Bun, React 19, Vite 8, and `@ui-sdk/react`.

## Install

```bash
bun add -D github:builtbyfriends/bench
```

Install the bundled agent skill:

```bash
npx skills add builtbyfriends/bench
```

## Quick Start (Zero Config)

Drop any `*.stories.tsx` file in your repo and run:

```bash
bunx bench dev
```

Bench auto-discovers `**/*.stories.{ts,tsx}`, serves a virtual `index.html` and viewer entry, and inherits your existing `vite.config.ts` if present.

### Optional Setup (`bench.setup.tsx`)

If your components need global CSS, providers, or story decorators, add `bench.setup.tsx` (or `bench/setup.tsx`):

```tsx
import "./src/styles.css"
import type { ReactElement } from "react"

export const decorators = [
  (story: () => ReactElement) => <div className="my-theme">{story()}</div>
]
```

### Optional Config (`bench.config.ts`)

Shared by `dev`, `build`, `render`, `verify`, `audit`, `docs`, and `mcp`:

```ts
import { defineConfig } from "@builtbyfriends/bench"

export default defineConfig({
  title: "My Design System",
  packageName: "my-ui",
  stories: ["src/**/*.stories.tsx"],
  port: 6062
})
```

## Agent-Native Features

- **JSON-First CLI**: Every command outputs deterministic `{ ok, data }` / `{ ok, error, suggestions }` JSON on `stdout` with non-zero exit codes on failure (pass `--plain` for human output, `--md` / `--mdx` for token-efficient Markdown).
- **Self-Healing Verification Loop**:
  ```bash
  bunx bench verify --changed --responsive   # light/dark runtime + axe a11y + mobile/desktop overflow
  bunx bench check-docs                      # validate component docs for required sections & slop
  bunx bench audit --path src                # flag hardcoded hex colors & raw native controls
  ```
- **Live `/llms.txt` & `/component/<slug>.md`**: Served directly from `bench dev` and emitted in `bench build` alongside `/manifest.json`.
- **WebMCP Viewer**: Bench's own UI is built on `@ui-sdk/react` and registers `snapshot`, `act`, and `query` via `registerTools(benchAgent, ...)` so browser agents can drive Bench semantically.
- **MCP Server**: Run `bunx bench mcp` (see `.mcp.json`) for IDE and remote agent hosts.
- **Bundled Skill**: Ships [.agents/skills/bench/SKILL.md](./.agents/skills/bench/SKILL.md) plus [llms.txt](./llms.txt) and [AGENTS.md](./AGENTS.md).

## CLI Commands

| Command | Purpose |
| --- | --- |
| `bench dev` | Start zero-config component workbench dev server |
| `bench build` | Build static viewer + `manifest.json` + `llms.txt` + component Markdown |
| `bench list [--md]` | List all components, story IDs, prop counts, and file paths |
| `bench search <query> [--md]` | Search components by keyword, props, parts, or descriptions |
| `bench show <name> [--md]` | Show extracted TypeScript props, slots, and stories |
| `bench verify <id> \| --all \| --changed [--responsive]` | Light/dark runtime, `axe-core` a11y, and overflow checks in one headless session |
| `bench audit [--path <dir>]` | Scan app code for hardcoded hex colors and raw native controls |
| `bench render <id>` | Capture 2x PNG/WebP/JPEG screenshots in headless Chromium |
| `bench inspect <id>` | Run `axe-core` audit + ARIA snapshot |
| `bench changed` | List stories transitively affected by git changes |
| `bench diff` | Show added/removed components, stories, and prop changes vs git base |
| `bench docs` / `bench check-docs` | Generate and validate component Markdown/MDX documentation |
| `bench graph` | Inspect resolved `uses`/`usedBy` graph, layer inversions, composition smells, and repeated JSX motifs |
| `bench similar` | Detect near-duplicate blocks/components via WL-JSX, prop-shape, token, and optional `--runtime` ARIA/visual similarity |
| `bench palette` | Print the ranked Primitives/Components palette for composing new UI |
| `bench analyze` | Run composition & block-alignment analysis (`--align`, `--compose <spec>`, `--offline`, `--runtime`) |
| `bench mcp` | Start the stdio MCP server |

## Composing Upstream Packages & App View Config

Pull stories and docs from an upstream design-system package or sibling workspace directory into your Bench viewer via the `compose` key in `bench.config.ts` or `bench.config.json` *(note: `compose` is a config option, not a CLI subcommand)*:

```ts
import { defineConfig } from "@builtbyfriends/bench"

export default defineConfig({
  title: "App UI",
  compose: [
    "seven-years",
    { package: "../core-ui", label: "core-ui" }
  ],
  // Optional: for internal app-view packages, limit required .mdx docs to shared layers (or set false).
  requireDocs: ["Primitives", "Components"]
})
```

Composed components appear alongside local ones in the sidebar, doc header, Composition tree, CLI (`bench list` / `bench show`), and `/llms.txt` with a subtle package badge so you can always tell what comes from an upstream package vs. local code. `bench check` / `bench check-docs` validate only local components.

## Example Design System

See [`examples/design-system`](./examples/design-system) for a minimal, complete design system with OKLCH light/dark tokens (`tokens/tokens.json` + `tokens/tokens.css`), a `Button` with variants/sizes/loading states, a linked `Spinner` subcomponent in **Composition**, and MDX docs with `<Playground />` at the top:

```bash
bun run example
```

## License

MIT
