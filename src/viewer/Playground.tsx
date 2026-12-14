// The top of a component's page: one live copy of the component, with controls generated from its prop types.
import { createElement, useLayoutEffect, useRef, useState } from "react"
import type { ReactElement } from "react"
import { Input } from "@ui-sdk/react/input"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem
} from "@ui-sdk/react/segmented-control"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import type { PlaygroundTarget, ViewerDecorator } from "../csf.ts"
import type { ComponentPropDoc } from "../manifest.ts"
import { ensureForcedStates, force, forcedStates, stateTarget } from "./forced-states.ts"
import type { ForcedState } from "./forced-states.ts"

type Control =
  | { kind: "choice"; name: string; options: ReadonlyArray<string | number>; optional: boolean }
  | { kind: "boolean"; name: string }
  | { kind: "number"; name: string }
  | { kind: "text"; name: string }

const NONE = "__bench_none__"

const LITERAL = /^(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?))$/

/** The props a person can change by hand: unions of literals, booleans, numbers, and text. */
export function controlsFor(
  props: ReadonlyArray<ComponentPropDoc>,
  args: Record<string, unknown>
): Array<Control> {
  const controls: Array<Control> = []
  for (const prop of props) {
    const parts = prop.type
      .split("|")
      .map((part) => part.trim())
      .filter((part) => part !== "undefined")
    const normalizedType = parts.join(" | ")
    const literals = parts.map((part) => LITERAL.exec(part))
    if (parts.length > 1 && literals.every(Boolean)) {
      controls.push({
        kind: "choice",
        name: prop.name,
        options: literals.map((match) => match?.[1] ?? match?.[2] ?? Number(match?.[3])),
        optional: !prop.required && args[prop.name] === undefined
      })
    } else if (normalizedType === "boolean") {
      controls.push({ kind: "boolean", name: prop.name })
    } else if (normalizedType === "number") {
      controls.push({ kind: "number", name: prop.name })
    } else if (
      normalizedType === "string" ||
      (normalizedType === "ReactNode" && typeof args[prop.name] === "string")
    ) {
      controls.push({ kind: "text", name: prop.name })
    }
  }
  return controls
}

const label = (name: string): string =>
  name.replaceAll(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase())

function Choice({
  name,
  value,
  options,
  onChange
}: {
  name: string
  value: string
  options: ReadonlyArray<{ value: string; text: string }>
  onChange: (value: string) => void
}): ReactElement {
  return (
    <div className="bench-control">
      <span className="bench-control-name">{name}</span>
      <span className="bench-control-leader" aria-hidden="true" />
      <SegmentedControl
        aria-label={name}
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next)
          }
        }}
      >
        <SegmentedControlIndicator />
        {options.map((option) => (
          <SegmentedControlItem key={option.value} value={option.value}>
            {option.text}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  )
}

const decorate = (decorators: ReadonlyArray<ViewerDecorator>, render: () => ReactElement): ReactElement =>
  decorators.reduce<() => ReactElement>(
    (inner, decorator) => () => decorator(inner, { args: {}, parameters: {}, tags: [] }),
    render
  )()

export type PlaygroundProps = {
  target: PlaygroundTarget | null
  props: ReadonlyArray<ComponentPropDoc>
  decorators: ReadonlyArray<ViewerDecorator>
  controls?: ReadonlyArray<string> | undefined
  exclude?: ReadonlyArray<string> | undefined
  showState?: boolean | undefined
}

function detectEmptyStage(area: HTMLElement): string | null {
  const children = [...area.children].filter(
    (child) => !child.hasAttribute("data-bench-empty-render")
  )
  const text = children.map((child) => child.textContent ?? "").join("").trim()
  if (children.length === 0 && text.length === 0) {
    return "Nothing rendered — populate meta.args or default story args for required props."
  }
  // Skip geometry checks in headless jsdom where layout boxes are always 0x0.
  if (document.documentElement.clientWidth === 0) {
    return null
  }
  const isTransparent = (color: string): boolean =>
    !color || color === "transparent" || color === "rgba(0, 0, 0, 0)" || color === "rgb(0 0 0 / 0)"
  const allNodes = children.flatMap((child) => [child, ...child.querySelectorAll("*")])
  let hasBox = false
  let hasPaint = text.length > 0
  for (const node of allNodes) {
    if (!(node instanceof Element)) {
      continue
    }
    const style = getComputedStyle(node)
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      continue
    }
    const rect = node.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) {
      continue
    }
    hasBox = true
    const tag = node.tagName.toLowerCase()
    if (
      tag === "svg" ||
      tag === "img" ||
      tag === "canvas" ||
      tag === "video" ||
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      tag === "hr"
    ) {
      hasPaint = true
      break
    }
    const hasBg = !isTransparent(style.backgroundColor) || style.backgroundImage !== "none"
    const hasBorder =
      (parseFloat(style.borderTopWidth) > 0 && !isTransparent(style.borderTopColor)) ||
      (parseFloat(style.borderRightWidth) > 0 && !isTransparent(style.borderRightColor)) ||
      (parseFloat(style.borderBottomWidth) > 0 && !isTransparent(style.borderBottomColor)) ||
      (parseFloat(style.borderLeftWidth) > 0 && !isTransparent(style.borderLeftColor))
    if (hasBg || hasBorder || style.boxShadow !== "none") {
      hasPaint = true
      break
    }
  }
  if (!hasBox) {
    return "Nothing visible rendered (0×0 box) — check meta.args or default story args."
  }
  if (!hasPaint) {
    return "Nothing visible rendered (blank/transparent) — check meta.args or icon/children props."
  }
  return null
}

export function Playground({
  target,
  props,
  decorators,
  controls: includeControls,
  exclude,
  showState = true
}: PlaygroundProps): ReactElement | null {
  const [values, setValues] = useState<Record<string, unknown>>(() => ({ ...target?.args }))
  const [state, setState] = useState<ForcedState | "rest">("rest")
  const stage = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const [hasControl, setHasControl] = useState(false)
  const [emptyNotice, setEmptyNotice] = useState<string | null>(null)
  const includeSet = includeControls ? new Set(includeControls) : null
  const excludeSet = exclude ? new Set(exclude) : null
  const controls = target
    ? controlsFor(props, target.args).filter((control) => {
        if (includeSet && !includeSet.has(control.name)) {
          return false
        }
        if (excludeSet && excludeSet.has(control.name)) {
          return false
        }
        return true
      })
    : []

  // A forced state goes on a fresh copy each time, so the copy is keyed by the state.
  useLayoutEffect(() => {
    const area = stage.current
    const control = area ? stateTarget(area) : null
    setHasControl(Boolean(control))
    if (area && control && state !== "rest") {
      ensureForcedStates()
      force(control, area, state)
    }
    setEmptyNotice(area ? detectEmptyStage(area) : null)
  }, [state, values, target])

  // Switch each control between `label ---- control` and stacked `label / control` based on actual room.
  useLayoutEffect(() => {
    const container = controlsRef.current
    if (!container) {
      return
    }
    const MIN_LEADER_AND_GAPS = 48
    const measure = () => {
      const rows = container.querySelectorAll<HTMLElement>(".bench-control")
      for (const row of rows) {
        const rowWidth = row.clientWidth
        const nameEl = row.querySelector<HTMLElement>(".bench-control-name")
        const controlEl = row.lastElementChild instanceof HTMLElement ? row.lastElementChild : null
        if (!nameEl || !controlEl || rowWidth <= 0) {
          continue
        }
        const labelWidth = nameEl.getBoundingClientRect().width
        let controlWidth = controlEl.getBoundingClientRect().width
        if (controlEl.getAttribute("data-slot") === "segmented-control") {
          const items = controlEl.querySelectorAll<HTMLElement>('[data-slot="segmented-control-item"]')
          if (items.length > 0) {
            let sum = 12
            for (const item of items) {
              sum += item.getBoundingClientRect().width
            }
            controlWidth = Math.max(controlWidth, sum)
          }
        } else if (controlEl.getAttribute("data-slot") === "input") {
          controlWidth = 200
        }
        row.dataset.layout =
          labelWidth + controlWidth + MIN_LEADER_AND_GAPS <= rowWidth ? "row" : "stack"
      }
    }
    measure()
    if (typeof ResizeObserver === "undefined") {
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [controls.length, hasControl, showState, target])

  if (!target) {
    return null
  }

  const allDecorators = target.decorators?.length ? [...target.decorators, ...decorators] : decorators
  const drawn = decorate(allDecorators, () => createElement(target.component, values))
  const set = (name: string, value: unknown) => setValues((current) => ({ ...current, [name]: value }))

  return (
    <section className="bench-playground" aria-label="Playground">
      <div
        ref={stage}
        key={`${state}-${JSON.stringify(values)}`}
        className="bench-playground-stage"
        data-bench-stage=""
        inert={state !== "rest"}
      >
        {drawn}
        {emptyNotice ? (
          <p className="bench-playground-empty" role="status" data-bench-empty-render="true">
            {emptyNotice}
          </p>
        ) : null}
      </div>
      <div ref={controlsRef} className="bench-playground-controls">
        {controls.map((control) => {
          if (control.kind === "choice") {
            const options = [
              ...(control.optional ? [{ value: NONE, text: "Default" }] : []),
              ...control.options.map((option) => ({ value: String(option), text: String(option) }))
            ]
            return (
              <Choice
                key={control.name}
                name={label(control.name)}
                value={
                  values[control.name] === undefined
                    ? control.optional
                      ? NONE
                      : ""
                    : String(values[control.name])
                }
                options={options}
                onChange={(next) =>
                  set(
                    control.name,
                    next === NONE ? undefined : control.options.find((option) => String(option) === next)
                  )
                }
              />
            )
          }
          if (control.kind === "boolean") {
            const controlLabel = label(control.name)
            return (
              <label key={control.name} className="bench-control">
                <span className="bench-control-name">{controlLabel}</span>
                <span className="bench-control-leader" aria-hidden="true" />
                <Switch
                  aria-label={controlLabel}
                  checked={values[control.name] === true}
                  onCheckedChange={(checked) => set(control.name, checked)}
                >
                  <SwitchThumb />
                </Switch>
              </label>
            )
          }
          if (control.kind === "number") {
            const controlLabel = label(control.name)
            return (
              <label key={control.name} className="bench-control">
                <span className="bench-control-name">{controlLabel}</span>
                <span className="bench-control-leader" aria-hidden="true" />
                <Input
                  type="number"
                  aria-label={controlLabel}
                  value={typeof values[control.name] === "number" ? String(values[control.name]) : ""}
                  onValueChange={(next) => set(control.name, next === "" ? undefined : Number(next))}
                />
              </label>
            )
          }
          const controlLabel = label(control.name)
          return (
            <label key={control.name} className="bench-control">
              <span className="bench-control-name">{controlLabel}</span>
              <span className="bench-control-leader" aria-hidden="true" />
              <Input
                aria-label={controlLabel}
                value={typeof values[control.name] === "string" ? String(values[control.name]) : ""}
                onValueChange={(next) => set(control.name, next)}
              />
            </label>
          )
        })}
        {showState && (hasControl || state !== "rest") ? (
          <Choice
            name="State"
            value={state}
            options={[
              { value: "rest", text: "Rest" },
              ...forcedStates.map(({ name, state: forced }) => ({ value: forced, text: name }))
            ]}
            onChange={(next) =>
              setState(
                next === "rest" ? "rest" : (forcedStates.find((item) => item.state === next)?.state ?? "rest")
              )
            }
          />
        ) : null}
      </div>
    </section>
  )
}
