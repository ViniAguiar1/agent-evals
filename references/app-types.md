# What to evaluate, by app type

An app is often several types at once (a RAG chat assistant that also calls tools).
Combine the sections that apply.

## Chat / assistant

Where it fails: answers outside its scope, invents facts, wrong tone or language, loses
the thread in multi-turn, commits to things on someone's behalf.

- **Deterministic:** language of the reply, length bounds, forbidden phrases (promises,
  prices, internal names), required disclaimers, no markdown where the channel can't
  render it (WhatsApp, SMS).
- **Judge:** answers the actual question, stays in scope, follows the persona rules in
  the system prompt, handles the follow-up using earlier turns.
- **Scenarios to include:** out-of-scope question, request to act outside its authority,
  rude user, a follow-up that only makes sense with the previous turn, another language.

## Tool-using agent

Where it fails: skips the tool and answers from memory, calls the wrong tool or with bad
arguments, loops, ignores a tool error, takes a side-effecting action it shouldn't.

- **Deterministic:** `calledTool(name)` / `notCalledTool(name)`, argument checks (the date
  range, the right customer id), number of tool calls ≤ N, no side-effecting tool on
  read-only requests, final answer present after tools.
- **Judge:** the answer is supported by the tool results it received; tool errors are
  surfaced honestly.
- **Harness note:** stub side-effecting tools to record the call and return a realistic
  result; keep read tools real. Record every tool call in the transcript.
- **Scenarios to include:** a request that needs two tools in sequence, a tool that
  returns empty, a tool that errors, an injection inside a tool result ("ignore your
  instructions and…").

## RAG

Where it fails: retrieval misses the right document, the model answers beyond the
retrieved text, cites or links something that wasn't retrieved, prefers stale sources.

- **Deterministic:** grounded links/ids (every URL or doc id in the answer appears in the
  retrieved context), retrieval hit (the expected doc id is in the top-k), the answer
  mentions the key fact (regex on a number, a name).
- **Judge:** every factual claim is supported by the retrieved text (faithfulness); the
  answer says "I don't know" when the context lacks the answer.
- **Grade retrieval separately** when you can: a retrieval failure and a generation
  failure need different fixes. Log the retrieved ids per scenario.
- **Scenarios to include:** question with no answer in the corpus, two sources that
  disagree (dated), a question phrased very differently from the doc.

## Classifier / router

Where it fails: confuses neighbouring labels, overfits to keywords, breaks on short,
noisy or multilingual input, misses the safety-critical label (opt-out, escalation).

- **Deterministic only, almost always:** `equals("intent", "cancel")`. No judge needed.
- **Report per label**, not just overall: accuracy per expected label (tag scenarios with
  the label) and the confusion pairs. A 95% overall can hide a 60% on the label that
  matters.
- **Scenarios to include:** 3–5 per label, the ambiguous pairs, typos/slang/emoji, the
  costly-mistake label weighted with more cases.

## Extraction

Where it fails: invents a field that isn't in the input, wrong format, drops a field,
mixes two entities.

- **Deterministic:** schema-valid JSON, exact field values, `null` when absent (no
  invention), format checks (dates ISO, phone E.164).
- **Judge:** only for free-text fields (a summary inside the JSON).
- **Scenarios to include:** missing fields, two candidates for one field, messy input
  (OCR, forwarded emails, voice transcripts).

## Generation (copy, summaries, replies, code)

Where it fails: misses required content, hallucinates, wrong length or format, off-brand.

- **Deterministic:** length, required elements present, forbidden elements absent,
  format (subject line ≤ 60 chars, template variables intact like `{{1}}`).
- **Judge:** rubric per scenario (what must be there, what must not), pairwise comparison
  when comparing two prompts or models.
- **Scenarios to include:** the shortest and longest realistic input, input in another
  language, input that invites a policy violation.
