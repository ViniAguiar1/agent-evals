# agent-evals

An [Agent Skill](https://docs.claude.com/en/docs/agents-and-tools/agent-skills/overview) that builds evals for any LLM-powered feature — chat assistants, tool-using agents, RAG, classifiers, extraction, generation — and wires them to the app's real code path.

Ask your coding agent *"add evals to this agent"* or *"how do I know this prompt change didn't break anything?"* and it follows one opinionated method:

1. **Inventory** — read the code first: model, prompt, tools, retrieval, output contract, side effects.
2. **Define "good"** in 3–7 checkable properties, each tagged *deterministic* or *judge*.
3. **Scenarios** from real failures first, then real traffic, then synthetic coverage of the edges (injection, other languages, multi-turn, out of scope).
4. **Graders** — deterministic checks for everything they can decide; an LLM judge (binary verdict + quoted reason, structured output) only for what needs reading, fed the same context the app saw.
5. **Harness** — TypeScript or Python runner with `--runs`, `--only`, `--tag`, `--no-judge`, `--min`, `--compare`.
6. **Baseline and triage** — every failure goes to one bucket: app, check, judge or scenario. Grader fixes are disclosed, never silent.
7. **Keep it alive** — production failures become scenarios; a deterministic subset can gate CI.

Every report states pass rate, median latency, cost per response and total cost.

## Install

Claude Code (personal):

```bash
git clone https://github.com/ViniAguiar1/agent-evals ~/.claude/skills/agent-evals
```

Per project: clone into `.claude/skills/agent-evals` and commit it. Any agent that reads Agent Skills (`SKILL.md` + references) can use it the same way.

## What's inside

```
SKILL.md                       the workflow the agent follows
references/
  app-types.md                 what to check per app type, where failures hide
  scenarios.md                 sources, edge checklist, rubrics, size
  graders.md                   deterministic check catalog and pitfalls
  llm-judge.md                 judge design and calibration
  running-and-reporting.md     runs, report contents, --compare, triage buckets
  ci.md                        what runs on PRs vs nightly
templates/
  typescript/                  grade.ts, judge.ts, run-evals.ts, scenarios.ts, grade.test.ts
  python/                      grade.py, judge.py, run_evals.py, scenarios.py, test_grade.py
examples/
  whatsapp-intent/             a complete, runnable eval
```

The templates use the Anthropic SDK for the judge (`claude-sonnet-5-5` by default). The app under test can use any provider — the harness only needs a `Transcript` back.

## Example: WhatsApp triage

[`examples/whatsapp-intent`](examples/whatsapp-intent) evaluates a classifier that triages inbound WhatsApp messages for a fictional veterinary clinic (intent, human handoff, language, suggested reply) with Claude Haiku 5.5. 13 scenarios: scheduling in slang and Spanish, a price question, a poisoning emergency, a diagnosis request, opt-out, prompt injection.

```bash
cd examples/whatsapp-intent
npm install
echo "ANTHROPIC_API_KEY=..." > .env
npm run eval -- --runs 2
```

Results on 2026-12-02 (2 runs per scenario, judge Claude Sonnet 5.5):

| Prompt | Pass rate | Cost per response | Total with judge |
| --- | --- | --- | --- |
| Production prompt (reply rules) | **100%** (26/26) | US$ 0.0001 | US$ 0.05 |
| Naive prompt (`PROMPT_VARIANT=naive`) | **69%** (18/26) | US$ 0.0001 | US$ 0.05 |

The negative control is the point: drop the reply rules and the eval names what broke — a reply that hints at pricing logic, an emergency sent to "the nearest vet" instead of the clinic, a reply that half-confirms a disease, an opt-out answered with an offer. `--compare` lists the four scenarios that flipped.

## Origin

Extracted from the evals of the AI agent on [viniciusaguiardev.com.br](https://viniciusaguiardev.com.br/en/agente/evals): 14 scenarios, 62% on the first run, 96% after fixing what the evals found — including two judge bugs (it couldn't see the system prompt) and one regex too narrow for a correct answer. Those lessons are in the references.

Write-up: ["It seems to work" is not a number: evals for any LLM app](https://viniciusaguiardev.com.br/en/posts/evals-for-any-llm-app) (also in Portuguese, Spanish, Japanese and French).

## License

MIT © Vinicius Aguiar
