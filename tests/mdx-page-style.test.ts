import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { compile } from "@mdx-js/mdx"
import { describe, expect, it } from "bun:test"
import { parseSync } from "oxc-parser"
import { rewriteMdxImports } from "../src/bun-server.ts"
import { pageMdxOptions } from "../src/mdx-options.ts"

// A component page is its MDX doc as written: no boxes, cards or panels around its parts.
describe("MDX page styles", () => {
  it("draws no fill, border or radius on anything inside a doc page", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../src/viewer/viewer.css"), "utf8")
    const rules = [...css.matchAll(/([^{}]*\.bench-(?:mdx|embed)[^{}]*)\{([^}]*)\}/g)]
    expect(rules.length).toBeGreaterThan(0)
    for (const [, _selector, body] of rules) {
      const boxed =
        /(?:^|;|\s)(?:background(?:-color)?|border(?:-[a-z-]+)?|box-shadow)\s*:\s*(?=\S)(?!none\b|0\b)/.exec(
          body ?? ""
        )
      expect(boxed).toBeNull()
    }
  })

  it("rewrites only real import/export specifiers in compiled MDX and never corrupts prose containing 'from ' or 'import '", async () => {
    const mdx = [
      'import { Avatar } from "./Avatar"',
      "",
      "Avatar derives two-letter initials and a deterministic background tone from `name`, or loads an image from `src`.",
      "",
      "You can also import `Avatar` from `@manyave/ui`."
    ].join("\n")
    const compiled = String(await compile(mdx, { ...pageMdxOptions, development: false }))
    const rootDir = resolve(import.meta.dirname, "..")
    const absMdx = resolve(rootDir, "examples/design-system/src/components/Avatar.mdx")
    const rewritten = rewriteMdxImports(compiled, absMdx, rootDir)

    expect(rewritten).toContain("examples/design-system/src/components/Avatar")
    expect(rewritten).not.toContain('from "react/jsx-runtime"')
    expect(rewritten).toContain('tone from ", _jsx(_components.code, {\n')
    const parsed = parseSync("out.mjs", rewritten, { sourceType: "module" })
    expect(parsed.errors).toEqual([])
  })
})
