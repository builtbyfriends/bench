import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { afterEach, describe, expect, it } from "bun:test"
import { z } from "zod"
import { createComponentViewerMcpServer } from "../src/mcp/server.ts"

const tempDirs: Array<string> = []

const textContentSchema = z.array(
  z.object({
    type: z.string(),
    text: z.string().optional()
  })
)

const listResponseSchema = z.object({
  totalComponents: z.number(),
  totalStories: z.number(),
  components: z.array(
    z.object({
      name: z.string(),
      stories: z.array(z.object({ id: z.string() }))
    })
  )
})

const detailResponseSchema = z.object({
  name: z.string(),
  props: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      required: z.boolean()
    })
  ),
  storySource: z.string()
})

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("component-viewer MCP server", () => {
  it("lists components and returns component details over MCP", async () => {
    const root = mkdtempSync(join(tmpdir(), "bench-mcp-"))
    tempDirs.push(root)
    mkdirSync(join(root, "src"), { recursive: true })

    writeFileSync(
      join(root, "src/Chip.tsx"),
      "export type ChipProps = { text: string; active?: boolean };\nexport function Chip({ text }: ChipProps) { return <span>{text}</span>; }\n",
      "utf8"
    )
    writeFileSync(
      join(root, "src/Chip.stories.tsx"),
      [
        "import preview from './preview';",
        "import { Chip } from './Chip';",
        "const meta = preview.meta({ title: 'UI/Chip', component: Chip });",
        "export const Default = meta.story({ args: { text: 'New' } });"
      ].join("\n"),
      "utf8"
    )

    const { server, close } = createComponentViewerMcpServer({ rootDir: root })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "test-client", version: "1.0.0" })

    await server.connect(serverTransport)
    await client.connect(clientTransport)

    try {
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
        "check_design_system",
        "check_docs",
        "find_similar_components",
        "get_component",
        "get_composition_graph",
        "get_composition_palette",
        "inspect_story",
        "list_components",
        "render_component_page",
        "render_story",
        "run_script",
        "search_components",
        "verify_story"
      ])

      const listResult = await client.callTool({ name: "list_components", arguments: {} })
      const listContent = textContentSchema.parse(listResult.content)
      const listPayload = listResponseSchema.parse(JSON.parse(listContent[0]?.text ?? "{}"))
      expect(listPayload.totalComponents).toBe(1)
      expect(listPayload.totalStories).toBe(1)
      expect(listPayload.components[0]?.stories[0]?.id).toBe("ui-chip--default")

      const detailResult = await client.callTool({
        name: "get_component",
        arguments: { query: "Chip" }
      })
      const detailContent = textContentSchema.parse(detailResult.content)
      const detailPayload = detailResponseSchema.parse(JSON.parse(detailContent[0]?.text ?? "{}"))
      expect(detailPayload.name).toBe("Chip")
      expect(detailPayload.props).toEqual([
        { name: "text", type: "string", required: true },
        { name: "active", type: "boolean", required: false }
      ])
      expect(detailPayload.storySource).toContain("export const Default = meta.story")

      // Code Mode (Psychoscript): chain multiple Bench host functions in a single confined call
      const scriptRes = await client.callTool({
        name: "run_script",
        arguments: {
          code: `
            const list = bench.listComponents();
            const detail = bench.getComponent(list.components[0].name, false);
            const graph = bench.getCompositionGraph();
            const confined =
              typeof process === "undefined" &&
              typeof fetch === "undefined" &&
              typeof Bun === "undefined";
            return {
              confined,
              count: list.totalComponents,
              requiredProps: detail.props.filter((p) => p.required).map((p) => p.name),
              graphNodes: graph.nodes.length
            };
          `
        }
      })
      const scriptContent = textContentSchema.parse(scriptRes.content)
      const scriptPayload = JSON.parse(scriptContent[0]?.text ?? "{}") as {
        ok: boolean
        value: { confined: boolean; count: number; requiredProps: Array<string>; graphNodes: number }
      }
      expect(scriptPayload.ok).toBe(true)
      expect(scriptPayload.value).toEqual({
        confined: true,
        count: 1,
        requiredProps: ["text"],
        graphNodes: 1
      })
    } finally {
      await client.close()
      await close()
    }
  })
})
