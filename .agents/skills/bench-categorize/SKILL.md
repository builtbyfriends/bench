---
name: bench-categorize
description: Audits a design system's Bench stories and components to ensure every item is placed in the right canonical layer (Tokens, Primitives, Components, Blocks, or optional Examples) and flags data-fetching features that belong in the app instead of Bench. Use when organizing a component library, reviewing new stories, or migrating legacy categories.
---

# Bench Categorization Audit

Audit every story and component in a Bench catalog so each one lives in the exact right layer.

## Canonical Layers (in order)

1. **`Tokens/`** — Semantic design tokens (color, spacing, radius, size, typography, elevation).
2. **`Primitives/`** — Styled HTML elements. Wraps a single native HTML element (or minimal slot markup) with tokenized styles/variants and no composed design-system subcomponents (e.g., `Spinner`, `Surface`, `Text`, `Divider`, `Badge`).
3. **`Components/`** — Undoubtedly reusable compositions of primitives. Domain-agnostic UI building blocks that work in any product (e.g., `Button` composing `Spinner`/`Tooltip`, `Dialog`, `Select`, `Combobox`, `DataTable`, `Tabs`).
4. **`Blocks/`** — Pseudo-reusable, usually domain-specific compositions of components and primitives. Encodes product/domain structure or terminology while remaining pure/prop-driven (e.g., `Action Bar`, `Composer`, `Comment`, `BoardCard`, `MemberRow`, `BillingSummary`).
5. **`Examples/`** *(optional)* — Puts previous layers together in situ as full-screen or multi-block reference views. Does **not** export reusable components and does **not** require a component `.mdx` doc.
6. **Outside Bench (App / Features)** — Anything that fetches data, mutates server state, reads app router/session/auth context, or couples to backend clients. Do not keep data-fetching features in Bench; split out a pure prop-driven `Blocks/` component and keep the data-fetching wrapper in the app.

## Audit Procedure

1. **Inventory the catalog**:
   ```bash
   bench list --md
   ```
2. **Inspect composition and imports for each entry**:
   ```bash
   bench show <ComponentName> --plain
   ```
   Check three signals in the component source and `bench show` output:
   - **Imports**: Does it import API/RPC clients, queries, stores, or app routing?
   - **Composition tree**: Does it compose other design-system components, or just style one native HTML element?
   - **Domain specificity**: Would another unrelated product reuse this exact component name and prop surface unchanged?
3. **Classify using this decision order**:
   1. Imports data fetching / app router / auth / backend state? → **Not Bench** (extract pure UI into `Blocks/` or move to app).
   2. Doesn't export a reusable component; only shows existing layers together in situ? → **`Examples/`**.
   3. Showcases design tokens (CSS vars, swatches, scales)? → **`Tokens/`**.
   4. Single styled HTML element with no composed design-system components? → **`Primitives/`**.
   5. Domain-agnostic, undoubtedly reusable composition of primitives? → **`Components/`**.
   6. Domain-specific or multi-component product composition? → **`Blocks/`**.
4. **Check common misclassifications**:
   | Mistake | Fix | Why |
   | --- | --- | --- |
   | `Components/Spinner` or `Components/Divider` | `Primitives/Spinner`, `Primitives/Divider` | Single styled HTML element with no subcomponent composition. |
   | `Components/Comment` or `Components/BoardCard` | `Blocks/Comment`, `Blocks/BoardCard` | Domain-specific composition of avatar, text, chips, and actions. |
   | `Blocks/SettingsPage` (not exported) | `Examples/Settings Page` | Reference page showing layers in situ, not an exported reusable block. |
   | `Blocks/UserProfile` (calls `useQuery`) | Split: `Blocks/UserProfileCard` (props only) + app feature | Data fetching belongs in the app, not Bench. |
   | `Overlays/Dialog`, `Table/DataTable`, `Views/Sidebar` | `Components/Dialog`, `Components/DataTable`, `Blocks/Sidebar` | Non-canonical top-level categories fail `bench check-docs` (`INVALID_CATEGORY`). |
5. **Apply moves & verify**:
   - Update `meta.title` in `*.stories.tsx` and `title:` in companion `*.mdx` frontmatter.
   - Update any `<Story id="..." />` references whose prefix changed (e.g. `components-spinner--sizes` → `primitives-spinner--sizes`).
   - Run until both exit `0`:
     ```bash
     bench check-docs
     bench verify --all
     ```
