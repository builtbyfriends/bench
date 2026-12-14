import { defineConfig } from "@builtbyfriends/bench"

export default defineConfig({
  title: "Example Design System",
  packageName: "@example/ui",
  stories: ["src/**/*.stories.tsx"],
  tokensManifest: "./tokens/tokens.json",
  port: 6062
})
