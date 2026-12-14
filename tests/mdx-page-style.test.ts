import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// A component page is its MDX doc as written: no boxes, cards or panels around its parts.
describe("MDX page styles", () => {
  it("draws no fill, border or radius on anything inside a doc page", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../src/viewer/viewer.css"), "utf8")
    const rules = [...css.matchAll(/([^{}]*\.bench-(?:mdx|embed)[^{}]*)\{([^}]*)\}/g)]
    expect(rules.length).toBeGreaterThan(0)
    for (const [, selector, body] of rules) {
      const boxed =
        /(?:^|;|\s)(?:background(?:-color)?|border(?:-[a-z-]+)?|box-shadow)\s*:\s*(?=\S)(?!none\b|0\b)/.exec(
          body ?? ""
        )
      expect(boxed, `${selector?.trim()} adds a box: ${body?.trim()}`).toBeNull()
    }
  })
})
