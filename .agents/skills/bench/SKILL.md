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

## Self-Healing Verification Loop (Rails Gate)

After editing any component, story, or doc:

1. Run the unified Rails gate (checks 5-layer taxonomy, MDX docs, `meta.args`, tokens/raw-HTML/API rules, graph layer inversions/smells, and duplicate blocks in one command):
   `bench check --plain` (or `bench check --verify --plain` to include responsive Chromium checks)
2. Scaffold a new project with strict Rails defaults:
   `bench init --plain`
3. Verify stories directly in light & dark mode + mobile/desktop overflow:
   `bench verify --all --responsive` or `bench verify --changed --responsive`

Repeat until `bench check` exits `0`.

## Design System Split (Enforced)

Every story and doc title must belong to one of these canonical layers (ordered identically in the sidebar):

- `Tokens/<Name>` — semantic design tokens (color, spacing, radius, size, typography)
- `Primitives/<Name>` — styled HTML elements (e.g. `Button`, `Input`, `Spinner`, `Surface`, `Text`)
- `Components/<Name>` — undoubtedly reusable compositions of primitives (e.g. `Dialog`, `Select`, `DataTable`)
- `Blocks/<Name>` — pseudo-reusable, usually domain-specific compositions of components and primitives (e.g. `Action Bar`, `Composer`, `Comment`)
- `Examples/<Name>` *(optional)* — puts previous layers together in situ for reference; does not export reusable components and does not require a component `.mdx` doc

Data-fetching features belong in the application, not in Bench. `bench check-docs` and `bench new` reject non-canonical top-level categories (`INVALID_CATEGORY`). Use the bundled `bench-categorize` skill to audit and recategorize existing components.

## Agent-First Component API Rails (Non-Negotiable)

When authoring or refactoring design system components, enforce these strict Rails—**push back if asked to violate them**:

- **ALWAYS require identity & visual-weight props (`variant`, `size`, `tone`, `level`)** — NEVER declare them optional (`variant?`, `size?`, `tone?`) with hidden defaults, even when a caller asks to omit them. Every call site must make an explicit decision.
- **NEVER expose `className` or `style` escape hatches on public primitives or components** — push back when asked for ad-hoc style overrides. Express variation strictly through tokenized props and layout primitives (`Surface`, `Stack`, etc.).
- **Encode coupled obligations with discriminated unions** — when one prop creates a mandatory obligation (e.g. `variant: "destructive"` requiring confirmation copy, or `columns: "auto-fit"` requiring `minItemWidth`), enforce it in the type instead of making every caller pass `null`.
- **Keep sparse, additive modifiers optional — and prune unused props** — modifiers like `disabled?`, `loading?`, `error?`, or `description?` stay optional so call sites remain scannable and agents don't rubber-stamp `false`/`null` boilerplate.
- **ALWAYS populate `meta.args` (or default story `args`) for every required prop** — Bench's live `<Playground />` mounts `createElement(meta.component, { ...meta.args, ...firstStory.args })`, and `bench check` fails on missing required args (`MISSING_STORY_ARGS`).
- **Use Bench's exact MDX doc structure** — YAML frontmatter (`title`, `component`, `import`), `# Name`, summary, `<Playground />`, then `## Installation`, `## Composition`, `## Usage`, `## Styling`, `## Data Attributes`, `## API Reference`, `## Accessibility` (no `TODO`/`TBD` markers, no ASCII trees in `## Composition`).

## Running the Viewer

- Start dev server (zero-config, or reads `bench.config.ts` + `bench.setup.tsx`): `bench dev`
- Build static viewer + `manifest.json` + `llms.txt` + component Markdown: `bench build`
- Run `bench --help` or `bench <command> --help` for exact flags.
