// Bench draws a story in its hover, pressed, focus and disabled states without the component's help:
// every stylesheet rule that uses :hover, :active or a focus pseudo-class gets a copy keyed to a
// data-bench-* attribute, and bench sets that attribute on the copy of the story it forces.

const PSEUDO = /:(hover|active|focus-visible|focus-within|focus)(?![\w-])/g

const rewrite = (text: string): string =>
  text.replaceAll(PSEUDO, (_match, name: string) => `[data-bench-${name}]`)

const prelude = (rule: CSSRule): string => rule.cssText.slice(0, rule.cssText.indexOf("{")).trim()

function copies(rules: CSSRuleList, wrap: (inner: string) => string, out: Array<string>): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      if (new RegExp(PSEUDO.source).test(rule.selectorText)) {
        out.push(wrap(rewrite(rule.cssText)))
      } else if (rule.cssRules.length > 0) {
        copies(rule.cssRules, (inner) => wrap(`${rule.selectorText}{${inner}}`), out)
      }
    } else if (rule instanceof CSSGroupingRule || rule instanceof CSSConditionRule) {
      copies(rule.cssRules, (inner) => wrap(`${prelude(rule)}{${inner}}`), out)
    }
  }
}

let signature = ""

/** Keeps one stylesheet of forced-state copies in step with the page's stylesheets. */
export function ensureForcedStates(): void {
  const sheets = [...document.styleSheets].filter(
    (sheet) => !(sheet.ownerNode instanceof HTMLElement && sheet.ownerNode.dataset.benchForced)
  )
  const readable = sheets.flatMap((sheet) => {
    try {
      return [sheet.cssRules]
    } catch {
      return []
    }
  })
  const next = readable.map((rules) => rules.length).join(",")
  if (next === signature) {
    return
  }
  signature = next
  const out: Array<string> = []
  for (const rules of readable) {
    copies(rules, (inner) => inner, out)
  }
  let style = document.head.querySelector<HTMLStyleElement>("style[data-bench-forced]")
  if (!style) {
    style = document.createElement("style")
    style.dataset.benchForced = "true"
    document.head.append(style)
  }
  style.textContent = out.join("\n")
}

export type ForcedState = "hover" | "active" | "focus" | "disabled"

export const forcedStates: ReadonlyArray<{ name: string; state: ForcedState }> = [
  { name: "Hover", state: "hover" },
  { name: "Pressed", state: "active" },
  { name: "Focus", state: "focus" },
  { name: "Disabled", state: "disabled" }
]

const INTERACTIVE =
  'button, a[href], input, select, textarea, summary, [tabindex], [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"]'

/** The control a story's states apply to: the first focusable, clickable element in it. */
export const stateTarget = (stage: Element): HTMLElement | null =>
  stage.querySelector<HTMLElement>(INTERACTIVE)

/** Puts an element (and, for hover, press and focus-within, its ancestors up to the stage) into a state. */
export function force(target: HTMLElement, stage: HTMLElement, state: ForcedState): void {
  if (state === "disabled") {
    target.setAttribute("disabled", "")
    target.setAttribute("aria-disabled", "true")
    target.dataset.disabled = ""
    return
  }
  const own = state === "focus" ? ["focus", "focus-visible"] : [state]
  const up = state === "focus" ? "focus-within" : state
  for (const name of own) {
    target.setAttribute(`data-bench-${name}`, "")
  }
  for (let node: HTMLElement | null = target; node && node !== stage; node = node.parentElement) {
    node.setAttribute(`data-bench-${up}`, "")
  }
}
