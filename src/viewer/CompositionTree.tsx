import type { MouseEvent, ReactElement } from "react"
import type { ComponentEntry, CompositionNode } from "../manifest.ts"

function slugify(input: string): string {
  return input
    .trim()
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/[^a-zA-Z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .toLowerCase()
}

type ComponentLinkTarget = {
  slug: string
  label: string
  category: string
  sourceLabel?: string | undefined
}

function splitTitle(title: string): { category: string; label: string } {
  const parts = title.split("/").filter(Boolean)
  if (parts.length <= 1) {
    return { category: "Components", label: title }
  }
  const label = parts.at(-1) ?? title
  const category = parts.slice(0, -1).join(" / ")
  return { category, label }
}

function buildComponentLookup(components: ReadonlyArray<ComponentEntry>): Map<string, ComponentLinkTarget> {
  const map = new Map<string, ComponentLinkTarget>()
  for (const entry of components) {
    const slug = slugify(entry.title)
    const { category, label } = splitTitle(entry.title)
    const target: ComponentLinkTarget = {
      slug,
      label,
      category,
      sourceLabel: entry.source?.label
    }
    const byName = slugify(entry.name)
    if (byName && !map.has(byName)) {
      map.set(byName, target)
    }
    const byLabel = slugify(label)
    if (byLabel && !map.has(byLabel)) {
      map.set(byLabel, target)
    }
  }
  return map
}

function resolveComponentLink(
  node: CompositionNode,
  lookup: ReadonlyMap<string, ComponentLinkTarget>,
  currentSlug: string
): ComponentLinkTarget | undefined {
  if (node.kind === "slot") {
    return undefined
  }
  const candidates: Array<string> = [slugify(node.name)]
  if (node.name.includes(".")) {
    const tail = node.name.split(".").at(-1)
    if (tail) {
      candidates.push(slugify(tail))
    }
  }
  if (node.name.startsWith("ui-")) {
    candidates.push(slugify(node.name.slice(3)))
  }
  for (const key of candidates) {
    const match = lookup.get(key)
    if (match && match.slug !== currentSlug) {
      return match
    }
  }
  return undefined
}

function buildComponentHref(slug: string): { href: string; inFrame: boolean } {
  if (typeof window === "undefined") {
    return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: false }
  }
  const inFrame = window.parent !== window
  if (inFrame) {
    return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: true }
  }
  if (window.location.pathname.startsWith("/component/")) {
    const search = window.location.search
    return { href: `/component/${encodeURIComponent(slug)}${search}`, inFrame: false }
  }
  return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: false }
}

function TreeBranch({
  nodes,
  lookup,
  currentSlug
}: {
  nodes: ReadonlyArray<CompositionNode>
  lookup: ReadonlyMap<string, ComponentLinkTarget>
  currentSlug: string
}): ReactElement | null {
  if (nodes.length === 0) {
    return null
  }
  return (
    <ul className="bench-tree-branch" role="group">
      {nodes.map((node, index) => {
        const match = resolveComponentLink(node, lookup, currentSlug)
        const key = `${node.kind ?? "component"}:${node.name}:${index}`
        const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
          if (
            !match ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          ) {
            return
          }
          if (typeof window !== "undefined" && window.parent && window.parent !== window) {
            event.preventDefault()
            window.parent.postMessage(
              { type: "bench:select-component", componentSlug: match.slug },
              window.location.origin
            )
          }
        }
        const linkTarget = match ? buildComponentHref(match.slug) : null
        return (
          <li key={key} className="bench-tree-item" role="treeitem" aria-expanded={node.children.length > 0 ? true : undefined}>
            <div className="bench-tree-row">
              {match && linkTarget ? (
                <a
                  className="bench-tree-link"
                  href={linkTarget.href}
                  target={linkTarget.inFrame ? "_top" : undefined}
                  onClick={handleClick}
                >
                  <span className="bench-tree-name">{node.name}</span>
                  <span className="bench-tree-meta">
                    {match.sourceLabel ? `${match.category} · ${match.sourceLabel}` : match.category}
                  </span>
                </a>
              ) : (
                <span className={node.kind === "slot" ? "bench-tree-slot" : "bench-tree-node"}>
                  {node.name}
                </span>
              )}
            </div>
            <TreeBranch nodes={node.children} lookup={lookup} currentSlug={currentSlug} />
          </li>
        )
      })}
    </ul>
  )
}

export function CompositionTree({
  rootName,
  currentSlug,
  nodes,
  components
}: {
  rootName: string
  currentSlug: string
  nodes: ReadonlyArray<CompositionNode>
  components: ReadonlyArray<ComponentEntry>
}): ReactElement | null {
  if (nodes.length === 0) {
    return null
  }
  const lookup = buildComponentLookup(components)
  return (
    <section className="bench-section" aria-label="Composition">
      <div className="bench-tree" role="tree" aria-label={`${rootName} component hierarchy`}>
        <div className="bench-tree-root">
          <span className="bench-tree-name">{rootName}</span>
        </div>
        <TreeBranch nodes={nodes} lookup={lookup} currentSlug={currentSlug} />
      </div>
    </section>
  )
}
