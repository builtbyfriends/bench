import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { runCli } from "../src/cli-commands.ts"
import { loadSkillEvalScenarios, loadSkillInstruction, runSkillEval } from "../src/skill-eval.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")
const FIXTURE_ROOT = resolve(REPO_ROOT, "evals/skills/fixture-ds")
const SCENARIOS_PATH = resolve(REPO_ROOT, "evals/skills/bench-skills.json")

describe("Bench skill eval harness", () => {
  it("loads all three production SKILL.md files", () => {
    for (const skill of ["bench", "bench-categorize", "bench-align"] as const) {
      const content = loadSkillInstruction(skill, resolve(REPO_ROOT, ".agents/skills"))
      expect(content).toContain(`name: ${skill}`)
    }
  })

  it("passes every known-good fixture and rejects every plausible bad baseline output", async () => {
    const scenarios = loadSkillEvalScenarios(SCENARIOS_PATH, "all")
    expect(scenarios.length).toBeGreaterThanOrEqual(9)

    const summary = await runSkillEval({
      rootDir: FIXTURE_ROOT,
      scenarios,
      skillsDir: resolve(REPO_ROOT, ".agents/skills"),
      offline: true,
      ab: true
    })

    expect(summary.mode).toBe("offline")
    expect(summary.passed).toBe(scenarios.length)
    expect(summary.failed).toBe(0)
    expect(summary.passRate).toBe(1)

    // Every single plausible bad baseline output must be rejected by the grader.
    expect(summary.baseline).toBeDefined()
    expect(summary.baseline?.passed).toBe(0)
    expect(summary.baseline?.failed).toBe(scenarios.length)
    for (const bad of summary.baseline?.results ?? []) {
      expect(bad.passed, `Expected baseline failure for ${bad.scenarioId}`).toBe(false)
      expect(bad.failures.length).toBeGreaterThan(0)
    }
  })

  it("runs `bench eval --skill all --offline --ab --plain` via CLI", async () => {
    const res = await runCli([
      "eval",
      "--skill",
      "all",
      "--offline",
      "--ab",
      "--plain",
      "--root",
      FIXTURE_ROOT
    ])
    expect(res.exitCode).toBe(0)
    expect(res.stdout).toContain("# Bench Skill Eval Report (offline)")
    expect(res.stdout).toContain("With skill: **13/13** (100%)")
    expect(res.stdout).toContain("Without skill (baseline): **0/13** (0%)")
  })
})
