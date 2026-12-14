---
name: bench-align
description: Scan a design system with Bench to recommend optimal compositions from existing Primitives/Components and align near-duplicate Blocks without over-abstracting.
---

# Bench Composition & Block Alignment Audit

Use this skill whenever the user asks to:
- Design the optimal composition for a new or existing component out of the design system's Primitives and Components.
- Find near-duplicate Blocks or Components ("two blocks that look pretty much the same") and align or unify them.
- Audit a design system for prop explosion, boolean-prop soup, repeated JSX motifs, or layer inversions.

## Workflow

### 1. Pull deterministic evidence first (zero guessing)
Run Bench's deterministic analyzers via CLI or MCP before reading arbitrary files:

```bash
bench graph --plain
bench similar --plain
bench palette --plain
```

(Or call MCP tools `get_composition_graph`, `find_similar_components`, and `get_composition_palette`.)

When visual layout drift may exist despite different JSX implementations (e.g. `<table>` vs CSS Grid), run:

```bash
bench similar --layer Blocks --runtime --plain
```

### 2. Inspect only the shortlisted top candidates
- For the top 3–5 candidate pairs from `bench similar`, read their source files (`bench show <Name> --md`) and optionally render their canonical stories (`bench render <storyId> --theme light --crop component`) to confirm visual alignment.
- Check `bench graph` for:
  - **Layer inversions** (`Primitives/` importing `Components/` or `Blocks/`, or `Components/` importing `Blocks/`).
  - **Repeated JSX motifs** (≥ 3-node subtrees repeated across components).
  - **Composition smells**: `boolean-prop-soup` (≥ 3 custom booleans), `prop-bloat` (> 10 custom props), `slot-escape-hatch-sprawl` (≥ 2 `ReactNode`/`*ClassName`/`render*` props), `conditional-jsx-branching` (≥ 4 branches), and `raw-html-reimplementation`.

### 3. Decide: Merge vs. Extract Shared Composition vs. Keep Separate
Apply strict anti-over-abstraction rules before recommending any refactor:

| Situation | Decision | Why |
| --- | --- | --- |
| Score ≥ 0.80, ≤ 3 differing props, same product intent | **`merge-or-unify`** | Eliminate duplicate maintenance cleanly without adding mode flags. |
| High structural/token overlap, 3–4 differing props | **`extract-shared-composition`** | Extract a composable `Component/` with explicit `children` / compound parts, then compose both `Blocks/` on top of it. |
| Similar layout but ≥ 5 diverging props or distinct domain jobs | **`keep-separate-with-shared-primitive`** | Merging would create boolean-flag soup (`isCompact`, `hideFooter`, `isInvoice`). Keep both blocks separate and share only the lower-level `Primitive/` or `Component/`. |
| Pattern appears in < 3 places (especially while requirements are still evolving) | **Do NOT extract yet (Rule of Three)** | Duplicating 20–40 lines twice is cheaper than maintaining a premature abstraction with `if/else` flags. Wait for a 3rd independent caller. |

### 4. Composable Component Authoring Rules
When designing or refactoring a component's API:
- **Split monolithic prop soup into compound parts**: Whenever a component has ≥ 3 custom booleans (`showHeader`, `hideFooter`, `isCompact`), > 10 custom props, ≥ 2 `ReactNode`/`*ClassName`/`render*` slot props, or ≥ 4 conditional JSX branches, refactor it into composable subparts (`Root` + `Header` / `Body` / `Footer` / `Item` via `children` and `data-slot`) instead of adding more config props.
- **Keep atomic leaf controls flat**: Do NOT over-split simple leaf controls with a compact, orthogonal API (`<Button variant="solid" size="md">Save</Button>`, `<Badge tone="neutral" size="sm">Active</Badge>`) into `<Button.Root><Button.Label>...</Button.Label></Button.Root>`. Compound parts are only for multi-region components or shared interactive state.
- **Polymorphism via `render` prop — NEVER `as` prop**: When a component needs to render as another element (e.g., `<Button>` rendering as an `<a>` link), accept a `render` prop (`render={<a href="/docs" />}` or `render={(props) => <a {...props} />}`), following `ui-sdk` / Base UI. Never introduce an `as?: ElementType` prop.
- **Compose upstream packages via `bench.config.ts`**: If a project consumes an upstream design-system package (e.g. `seven-years` or `../core-ui`), add `compose: ["seven-years"]` in `bench.config.ts` so Bench pulls in and links upstream components instead of duplicating them locally.

### 5. Output a concrete, closed-world proposal
For every recommendation, include:
1. **Evidence**: exact similarity sub-scores (`wlJsx`, `props`, `styleTokens`, `aria`/`visual`), shared dependencies, and differing props.
2. **Why NOT to merge** (divergence check): explicitly note what differs so the team doesn't accidentally couple unrelated domain concepts.
3. **Target composition**: runnable TSX using **only** real exports and required props from `bench palette` (never invent components, sub-parts, or props; never add `className`/`style` escape hatches to public primitives).
4. **Verification plan**: after applying any refactor, run:
   ```bash
   bench check-docs
   bench verify --changed --responsive
   ```
