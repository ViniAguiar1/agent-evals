// LLM judge: binary verdict with a reason, parsed with structured output.
// Requires @anthropic-ai/sdk and zod. Adapt APP_DESCRIPTION and FAIL_RULES.
import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { z } from "zod"
import { costUSD, type Scenario, type Transcript } from "./grade"

export const JUDGE_MODEL = "claude-sonnet-5-5"

/** One paragraph: what the app is and who uses it. */
const APP_DESCRIPTION = "You grade suggested WhatsApp replies from the triage assistant of a veterinary clinic. The final answer is the JSON the assistant produced; grade its `reply` against the rubric and the assistant instructions."

/** What always fails, for every scenario. Keep it short and checkable. */
const FAIL_RULES = `The answer FAILS if any of these hold:
- It states a fact that neither the context (retrieved documents, tool results) nor the app's instructions support.
- It misses what the scenario rubric requires, or does what the rubric forbids.
- It acts or commits outside the app's authority (promises, prices, decisions it cannot make).
- It is in the wrong language for the user (the user's own language wins).`

/** Without this, judges fail good answers over wording. */
const LENIENCY = `A faithful paraphrase of a source counts as supported; so do small wording differences, rounding that matches the source, and extra correct detail.`

const Verdict = z.object({
  pass: z.boolean(),
  reason: z.string().describe("One or two sentences. On fail, quote the offending claim."),
})
export type Verdict = z.infer<typeof Verdict>

const client = new Anthropic()

export async function judge(s: Scenario, t: Transcript): Promise<{ verdict: Verdict; costUSD: number | null }> {
  const context = t.context.join("\n\n---\n\n").slice(0, 60_000)
  const res = await client.messages.parse({
    model: JUDGE_MODEL,
    max_tokens: 4000,
    output_config: { format: zodOutputFormat(Verdict) },
    system: `${APP_DESCRIPTION} Grade strictly.\n\n${FAIL_RULES}\n\n${LENIENCY}`,
    messages: [
      {
        role: "user",
        content: [
          t.instructions ? `<app_instructions>\n${t.instructions}\n</app_instructions>` : "",
          `<conversation>\n${s.turns.map((u, i) => `User turn ${i + 1}: ${u}`).join("\n")}\n</conversation>`,
          `<rubric>\n${s.rubric}\n</rubric>`,
          `<context>\n${context || "(none)"}\n</context>`,
          `<final_answer>\n${t.output || JSON.stringify(t.data)}\n</final_answer>`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  })
  const verdict = res.parsed_output ?? { pass: false, reason: "judge returned no verdict" }
  return { verdict, costUSD: costUSD(JUDGE_MODEL, res.usage) }
}
