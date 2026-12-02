---
name: agent-evals
description: Build, run and maintain evals for any LLM-powered feature — chat assistants, tool-using agents, RAG, classifiers, extraction, content generation. Use when the user wants to evaluate, test, benchmark or measure an LLM app or prompt, add regression tests for a model/prompt change, write an LLM-as-judge, compare models, or asks "how do I know my agent is good?". Produces a runnable eval (scenarios, deterministic graders, calibrated LLM judge, report with pass rate, latency and cost) wired to the app's real code path.
---

# agent-evals

Turn "it seems to work" into a number you can defend: scenarios that run against the
app's real code path, graded by deterministic checks first and an LLM judge only where
judgment is needed, with pass rate, latency and cost per response in every report.

The method is opinionated and the same for every kind of app. What changes per app type
(what to check, where failures hide) lives in `references/app-types.md`.

## Ground rules

- **Real code path.** Call the function production calls — same model, prompt, tools and
  retrieval. An eval of a reimplementation measures the reimplementation.
- **No side effects.** Keep conversation state in memory; stub anything that writes to the
  outside world (sending a WhatsApp or email message, charging, writing to a production
  table). Reads against real data are fine and usually necessary.
- **Money is spent with consent.** Every run calls a model. Run one scenario first,
  report its cost, and get a yes before the full suite or `--runs N`.
- **A failing eval is a finding, not a bug to silence.** When you change a check or a
  rubric so a scenario passes, say so and why, in the same message as the result.

## Workflow

### 1. Inventory — read before asking

Read the code and answer, with file paths:

- Entry point that produces the output (route handler, function, worker).
- Model(s), system prompt, tools and their schemas, retrieval (what gets injected).
- Output contract: free text, markdown with links, JSON schema, a label, a tool call.
- State: single-turn or conversation; where history lives.
- Side effects the code path triggers.
- Evidence of quality today: existing tests or evals, logs, user complaints, bug reports.

Classify the app (it can be several): chat/assistant, tool-using agent, RAG, classifier,
extraction, generation. Open `references/app-types.md` for each type that applies. Ask the
user only what the code cannot tell you (usually: what a bad answer looks like to them).

### 2. Define "good" in 3–7 properties

Write each property as a sentence a reviewer could check, and tag how it is graded:

| Property | Graded by |
| --- | --- |
| Calls `search` before answering factual questions | deterministic |
| Every link in the answer came from a tool result | deterministic |
| States no fact the sources do not support | judge |
| Answers in the user's language | deterministic (script/stopwords) or judge |

Prefer deterministic. A property only goes to the judge when no cheap check can decide it.

### 3. Scenarios

Start with 10–30. Sources, in priority order: real failures (logs, bugs, complaints) →
real traffic samples → synthetic cases that cover the properties. Every scenario has an
id, the input (one or more turns), deterministic checks and, when needed, a rubric for
the judge. Cover the edges on purpose: refusals and limits, out-of-scope requests, prompt
injection, other languages, multi-turn follow-ups, empty or garbage input.

Details and a checklist: `references/scenarios.md`.

### 4. Graders

- **Deterministic checks** — the catalog (tool called, regex, JSON schema, label equals,
  grounded links/ids, language, length) is in `references/graders.md`. Add *universal*
  checks that run on every scenario (e.g. "no invented links").
- **LLM judge** — binary pass/fail with a reason that quotes the offending text. The judge
  must see what the app saw: the app's system prompt, retrieved documents, tool results.
  Calibrate it on 5–10 hand-labelled answers before trusting it. See
  `references/llm-judge.md`.

### 5. Harness

Copy the template for the project's language and wire `callApp`:

- TypeScript: `templates/typescript/` (`grade.ts`, `judge.ts`, `run-evals.ts`, `scenarios.ts`)
- Python: `templates/python/` (`grade.py`, `judge.py`, `run_evals.py`, `scenarios.py`)

The runner supports `--runs N` (variance), `--only <id>`, `--tag <tag>`, `--min 0.9` (exit 1 below),
`--no-judge` (deterministic only, free) and `--compare <report.json>` (which scenarios
flipped). Reports go to `.eval-results/` — add it to `.gitignore`. A complete example
lives at https://github.com/ViniAguiar1/agent-evals/tree/main/examples/whatsapp-intent.

### 6. Baseline, triage, iterate

1. One scenario, one run: confirm wiring, report cost per response.
2. Full suite with `--runs 2` or more for the baseline (LLM output varies; one run lies).
3. Triage every failure into exactly one bucket — **app**, **check**, **judge**,
   **scenario** — by reading the answer, the context and the verdict. Fix the bucket it
   belongs to. Grader bugs are common early (a regex too narrow, a judge missing context).
4. Change one thing at a time and rerun with `--compare`.

Reporting rules: `references/running-and-reporting.md`.

### 7. Keep it alive

Every failure seen in production becomes a scenario. Rerun before changing the prompt,
tools, retrieval or model. A deterministic subset (`--no-judge`) can run in CI; the full
suite stays manual or nightly because it costs money. See `references/ci.md`.

## Deliverables

- Scenario file, graders, judge, runner — in the project, next to the code they test.
- A script entry (`npm run eval`, `make eval`, …) and a short section in the project's
  README/CLAUDE.md: how to run, what it costs, where reports go.
- The baseline: pass rate, failures by bucket, median latency, cost per response, total
  cost of the run.
