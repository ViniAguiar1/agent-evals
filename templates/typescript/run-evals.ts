// Eval runner. Wire `callApp` to the function production calls, list your
// scenarios in scenarios.ts, then:
//
//   npx tsx run-evals.ts                     all scenarios, 1 run
//   npx tsx run-evals.ts --runs 3            variance
//   npx tsx run-evals.ts --only some-id      one scenario (repeatable)
//   npx tsx run-evals.ts --tag smoke         scenarios with a tag (repeatable)
//   npx tsx run-evals.ts --no-judge          deterministic checks only
//   npx tsx run-evals.ts --min 0.9           exit 1 below this pass rate
//   npx tsx run-evals.ts --compare .eval-results/<file>.json
//
// Costs money: run one scenario first and check the cost line.
import { execSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { costUSD, runCheck, type Check, type CheckResult, type Scenario, type Transcript } from "./grade"
import { JUDGE_MODEL, judge, type Verdict } from "./judge"
import { SCENARIOS, UNIVERSAL_CHECKS, callApp } from "./scenarios"

const CONCURRENCY = 4

export type RunResult = {
  scenario: string
  tags: string[]
  run: number
  output: string
  data?: unknown
  toolCalls: string[]
  checks: CheckResult[]
  verdict?: Verdict
  pass: boolean
  latencyMs: number
  appCostUSD: number | null
  judgeCostUSD: number | null
}

const argv = process.argv.slice(2)
const arg = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined)
const all = (n: string) => argv.flatMap((a, i) => (argv[i - 1] === n ? [a] : []))
const runs = Number(arg("--runs") ?? 1)
const min = arg("--min") === undefined ? undefined : Number(arg("--min"))
const compare = arg("--compare")
const noJudge = argv.includes("--no-judge")
const only = all("--only")
const tags = all("--tag")

async function runScenario(s: Scenario, run: number, universal: Check[]): Promise<RunResult> {
  const started = Date.now()
  let t: Transcript
  try {
    t = await callApp(s)
  } catch (err) {
    t = { output: "", toolCalls: [], context: [], error: String(err) }
  }
  const latencyMs = Date.now() - started

  const checks = t.error ? [{ check: "no error", pass: false, detail: t.error }] : [...s.checks, ...universal].map((c) => runCheck(c, t))
  let verdict: Verdict | undefined
  let judgeCost: number | null = null
  if (s.rubric && !noJudge && !t.error) {
    const j = await judge(s, t)
    verdict = j.verdict
    judgeCost = j.costUSD
  }

  return {
    scenario: s.id,
    tags: s.tags ?? [],
    run,
    output: t.output,
    data: t.data,
    toolCalls: t.toolCalls.map((c) => c.name),
    checks,
    verdict,
    pass: checks.every((c) => c.pass) && (verdict?.pass ?? true),
    latencyMs,
    appCostUSD: costUSD(t.model, t.usage),
    judgeCostUSD: judgeCost,
  }
}

async function pool<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++
        out[i] = await jobs[i]()
      }
    }),
  )
  return out
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0)

function gitCommit(): string | undefined {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()
  } catch {
    return undefined
  }
}

async function main() {
  const scenarios = SCENARIOS.filter((s) => (!only.length || only.includes(s.id)) && (!tags.length || tags.some((t) => s.tags?.includes(t))))
  if (!scenarios.length) throw new Error("no scenarios match the filters")
  console.log(`${scenarios.length} scenarios × ${runs} run(s)${noJudge ? ", no judge" : `, judge ${JUDGE_MODEL}`}\n`)

  const jobs = scenarios.flatMap((s) => Array.from({ length: runs }, (_, r) => () => runScenario(s, r + 1, UNIVERSAL_CHECKS)))
  const results = await pool(jobs, CONCURRENCY)

  for (const s of scenarios) {
    const rs = results.filter((r) => r.scenario === s.id)
    const ok = rs.filter((r) => r.pass).length
    console.log(`${ok === rs.length ? "✓" : "✗"} ${s.id.padEnd(28)} ${ok}/${rs.length}`)
    for (const r of rs.filter((x) => !x.pass)) {
      for (const c of r.checks.filter((c) => !c.pass)) console.log(`    · ${c.check}${c.detail ? ` (${c.detail})` : ""}`)
      if (r.verdict && !r.verdict.pass) console.log(`    · judge: ${r.verdict.reason}`)
    }
  }

  // Per tag: a 95% overall can hide a 60% on the label that matters.
  const allTags = [...new Set(results.flatMap((r) => r.tags))].sort()
  if (allTags.length > 1) {
    console.log("\nby tag")
    for (const tag of allTags) {
      const rs = results.filter((r) => r.tags.includes(tag))
      console.log(`  ${tag.padEnd(20)} ${pct(rs.filter((r) => r.pass).length / rs.length).padStart(4)} (${rs.filter((r) => r.pass).length}/${rs.length})`)
    }
  }

  const passed = results.filter((r) => r.pass).length
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b)
  const appCosts = results.map((r) => r.appCostUSD)
  const summary = {
    date: new Date().toISOString(),
    commit: gitCommit(),
    judgeModel: noJudge ? null : JUDGE_MODEL,
    runs,
    passRate: passed / results.length,
    passed,
    total: results.length,
    medianLatencyMs: latencies[Math.floor(latencies.length / 2)],
    appCostPerResponseUSD: appCosts.some((c) => c !== null) ? sum(appCosts) / results.length : null,
    totalCostUSD: sum(appCosts) + sum(results.map((r) => r.judgeCostUSD)),
  }
  const perResponse = summary.appCostPerResponseUSD === null ? "cost unknown (add the model to PRICES)" : `US$ ${summary.appCostPerResponseUSD.toFixed(4)} per response`
  console.log(
    `\npass rate ${pct(summary.passRate)} (${passed}/${results.length}) · median latency ${(summary.medianLatencyMs / 1000).toFixed(1)} s · ${perResponse} · total US$ ${summary.totalCostUSD.toFixed(2)}`,
  )

  if (compare) {
    const prev = JSON.parse(readFileSync(compare, "utf8")) as { results: RunResult[] }
    const rate = (rs: RunResult[], id: string) => {
      const x = rs.filter((r) => r.scenario === id)
      return x.length ? x.filter((r) => r.pass).length / x.length : undefined
    }
    const flips = scenarios
      .map((s) => ({ id: s.id, before: rate(prev.results, s.id), after: rate(results, s.id)! }))
      .filter((f) => f.before !== undefined && f.before !== f.after)
    console.log(`\nvs ${compare}`)
    if (!flips.length) console.log("  no changes")
    for (const f of flips) console.log(`  ${f.after > f.before! ? "↑" : "↓"} ${f.id.padEnd(28)} ${pct(f.before!)} → ${pct(f.after)}`)
  }

  mkdirSync(".eval-results", { recursive: true })
  const file = `.eval-results/${summary.date.replace(/[:.]/g, "-")}.json`
  writeFileSync(file, JSON.stringify({ summary, results }, null, 2))
  console.log(`\nreport: ${file}`)

  if (min !== undefined && summary.passRate < min) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
