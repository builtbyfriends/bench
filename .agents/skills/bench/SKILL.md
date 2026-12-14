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

1. Verify all stories (or only git-affected stories) in light & dark mode + mobile/desktop overflow:
   `bench verify --all` or `bench verify --changed --responsive`
2. Verify a single story directly:
   `bench verify <story-id> --responsive`
3. Validate required component docs and story `meta.args`:
   `bench check-docs`
4. Audit app code (and opt-in `api` rules from `bench.config.ts`):
   `bench audit --path src`

Repeat until every command exits `0`.

## Design System Split (Enforced)

Every story and doc title must belong to one of these canonical layers (ordered identically in the sidebar):

- `Tokens/<Name>` — semantic design tokens (color, spacing, radius, size, typography)
- `Primitives/<Name>` — styled HTML elements (e.g. `Button`, `Input`, `Spinner`, `Surface`, `Text`)
- `Components/<Name>` — undoubtedly reusable compositions of primitives (e.g. `Dialog`, `Select`, `DataTable`)
- `Blocks/<Name>` — pseudo-reusable, usually domain-specific compositions of components and primitives (e.g. `Action Bar`, `Composer`, `Comment`)
- `Examples/<Name>` *(optional)* — puts previous layers together in situ for reference; does not export reusable components and does not require a component `.mdx` doc

Data-fetching features belong in the application, not in Bench. `bench check-docs` and `bench new` reject non-canonical top-level categories (`INVALID_CATEGORY`). Use the bundled `bench-categorize` skill to audit and recategorize existing components.

## Agent-First Component API Design

When authoring or refactoring design system components, balance explicitness against call-site bloat:

- **Make semantic choices without a neutral default required** — e.g. `level` on `<Heading>`, `tone` on `<Alert>`/`<Banner>`, or `format` on a date/currency primitive. Keep genuine defaults optional (like `variant="secondary"` on `<Button>` when 80% of call sites use it).
- **Encode coupled obligations with discriminated unions** — when one prop creates a mandatory obligation, enforce it in the type instead of forcing every caller to pass `null`:
  - Destructive actions (`variant: "destructive"`) requiring a confirmation copy or handler.
  - Responsive auto-fit grids (`columns: "auto-fit"`) requiring `minItemWidth`.
  - Empty-state actions (`onAdd`) requiring an accessible `itemLabel`.
- **Keep sparse, additive modifiers optional — and prune unused props** — modifiers like `disabled?`, `loading?`, `error?`, or `description?` stay optional so call sites stay scannable and agents don't rubber-stamp `false`/`null` boilerplate. Delete props without a real product use case.
- **Populate `meta.args` or default story `args` for every required prop** — Bench's live `<Playground />` mounts `createElement(meta.component, { ...meta.args, ...firstStory.args })`, and `bench check-docs` flags required props missing from story args (`MISSING_STORY_ARGS`).
- **Opt-in strict API rules in `bench.config.ts`** — for closed-world token systems, configure `api: { requireProps: ["tone", "level"], forbidProps: ["className", "style"] }` and enforce them with `bench audit`.

## Running the Viewer

- Start dev server (zero-config, or reads `bench.config.ts` + `bench.setup.tsx`): `bench dev`
- Build static viewer + `manifest.json` + `llms.txt` + component Markdown: `bench build`
- Run `bench --help` or `bench <command> --help` for exact flags.
