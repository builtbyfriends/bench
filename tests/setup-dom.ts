import { JSDOM } from "jsdom"

// Ignore .css imports in unit tests (ViewerApp / Playground import stylesheet modules)
if (typeof Bun !== "undefined" && typeof Bun.plugin === "function") {
  Bun.plugin({
    name: "bench-test-css-stub",
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, () => ({
        contents: "export default {}",
        loader: "js"
      }))
    }
  })
}

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/"
})

const { window } = dom
const globalObj = globalThis as Record<string, unknown>
const winObj = window as unknown as Record<string, unknown>

const raf = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number
const caf = (id: number) => clearTimeout(id)

if (typeof window.requestAnimationFrame !== "function") {
  winObj["requestAnimationFrame"] = raf
}
if (typeof window.cancelAnimationFrame !== "function") {
  winObj["cancelAnimationFrame"] = caf
}
if (typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false
    })
  })
}
if (typeof winObj["ResizeObserver"] === "undefined") {
  class StubResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  winObj["ResizeObserver"] = StubResizeObserver
}

// Always bind JSDOM's core DOM/Event globals onto globalThis (even when Bun defines its own Event/CustomEvent)
const forceKeys = [
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "matchMedia",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "ResizeObserver",
  "Event",
  "CustomEvent",
  "EventTarget",
  "MessageEvent",
  "ErrorEvent",
  "CloseEvent",
  "HashChangeEvent",
  "PopStateEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "InputEvent",
  "PointerEvent",
  "UIEvent",
  "Node",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Document",
  "DocumentFragment",
  "MutationObserver",
  "DOMParser"
] as const

globalObj["window"] = window
globalObj["getComputedStyle"] = window.getComputedStyle.bind(window)
for (const key of forceKeys) {
  if (key === "window") continue
  if (winObj[key] !== undefined) {
    globalObj[key] = winObj[key]
  }
}

// Mirror all remaining DOM constructors & helpers from jsdom's window onto globalThis
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalObj) continue
  if (key.startsWith("_")) continue
  try {
    const desc = Object.getOwnPropertyDescriptor(window, key)
    if (desc && "value" in desc && desc.value !== undefined) {
      globalObj[key] = desc.value
    }
  } catch {
    // skip non-configurable / cross-origin getters
  }
}
