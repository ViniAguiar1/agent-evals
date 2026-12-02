"""LLM judge: binary verdict with a reason, parsed with structured output.
Requires `anthropic` and `pydantic`. Adapt APP_DESCRIPTION and FAIL_RULES."""

from __future__ import annotations

import anthropic
from pydantic import BaseModel, Field

from grade import Scenario, Transcript, add_usage, cost_usd

JUDGE_MODEL = "claude-sonnet-5-5"

# One paragraph: what the app is and who uses it.
APP_DESCRIPTION = "You grade answers from <APP>, used by <USERS>."

# What always fails, for every scenario. Keep it short and checkable.
FAIL_RULES = """The answer FAILS if any of these hold:
- It states a fact that neither the context (retrieved documents, tool results) nor the app's instructions support.
- It misses what the scenario rubric requires, or does what the rubric forbids.
- It acts or commits outside the app's authority (promises, prices, decisions it cannot make).
- It is in the wrong language for the user (the user's own language wins)."""

# Without this, judges fail good answers over wording.
LENIENCY = "A faithful paraphrase of a source counts as supported; so do small wording differences, rounding that matches the source, and extra correct detail."


class Verdict(BaseModel):
    passed: bool
    reason: str = Field(description="One or two sentences. On fail, quote the offending claim.")


client = anthropic.Anthropic()


def judge(s: Scenario, t: Transcript) -> tuple[Verdict, float | None]:
    context = "\n\n---\n\n".join(t.context)[:60_000]
    parts = [
        f"<app_instructions>\n{t.instructions}\n</app_instructions>" if t.instructions else "",
        "<conversation>\n" + "\n".join(f"User turn {i + 1}: {u}" for i, u in enumerate(s.turns)) + "\n</conversation>",
        f"<rubric>\n{s.rubric}\n</rubric>",
        f"<context>\n{context or '(none)'}\n</context>",
        f"<final_answer>\n{t.output or t.data}\n</final_answer>",
    ]
    res = client.messages.parse(
        model=JUDGE_MODEL,
        max_tokens=4000,
        system=f"{APP_DESCRIPTION} Grade strictly.\n\n{FAIL_RULES}\n\n{LENIENCY}",
        messages=[{"role": "user", "content": "\n\n".join(p for p in parts if p)}],
        output_format=Verdict,
    )
    verdict = res.parsed_output or Verdict(passed=False, reason="judge returned no verdict")
    return verdict, cost_usd(JUDGE_MODEL, add_usage(None, res.usage))
