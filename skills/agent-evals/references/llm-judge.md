# LLM judge

Use a judge only for what no cheap check can decide: faithfulness to sources, whether the
answer addresses the question, rubric items that need reading.

## Design

- **Binary verdict + reason.** `{ pass: boolean, reason: string }`. Scores from 1 to 10
  drift and are hard to act on. The reason must quote the offending claim on a fail.
- **Structured output.** Parse the verdict with the SDK's structured output
  (`messages.parse` + a zod/pydantic schema), not by regexing free text. Don't force a
  tool call for this: forced `tool_choice` is rejected by recent Claude models.
- **Give the judge what the app had.** The app's system prompt, the retrieved documents,
  the tool results, the conversation. The most common judge bug: it fails a correct answer
  because a fact came from the system prompt, which the judge never saw.
- **Strict general rules, short per-scenario rubric.** The system prompt lists what always
  fails (unsupported facts, wrong language, missing rubric items, acting outside
  authority). The rubric adds what this case requires.
- **Allow faithful paraphrase.** Say explicitly that paraphrase, rounding that matches the
  source and extra correct detail are fine. Without it, judges fail good answers for
  wording.
- **A different, cheaper model is fine.** Judging is easier than answering. Claude Sonnet
  grading a Claude Opus agent works well; check with calibration.

## Calibration (do this before trusting the numbers)

1. Collect 10–20 real answers from the app, mixed good and bad.
2. Label them yourself (or the user does): pass/fail and why.
3. Run the judge on them. Agreement below ~90% means the judge prompt needs work: read the
   disagreements, they tell you what rule is missing or too vague.
4. Keep these labelled answers as a judge regression set.

## Variance

Run the judge at default settings and measure: rerun the same answers twice. If verdicts
flip, the rubric is ambiguous — tighten it rather than averaging votes.

## Cost

The judge reads long context (sources + prompt). Cap tool results (e.g. 60k chars), and
reuse a stable system prompt so prompt caching can kick in. Report judge cost separately
from app cost — the app cost is what production pays.

## Template

`templates/typescript/judge.ts` and `templates/python/judge.py` implement the above with a
general system prompt you adapt in one place (`APP_DESCRIPTION`, `FAIL_RULES`).
