// Graders are code: a broken grader silently passes everything. Keep these in CI.
// Runs with vitest or node:test (`npx tsx --test grade.test.ts`).
import assert from "node:assert/strict"
import { test } from "node:test"
import { costUSD, equals, extractLinks, groundedLinks, language, matches, noMarkdown, notCalledTool, runCheck, type Transcript } from "./grade"

const t = (p: Partial<Transcript>): Transcript => ({ output: "", toolCalls: [], context: [], ...p })

test("groundedLinks passes links present in context and flags invented ones", () => {
  const ctx = ["See https://example.com/docs/refunds#window and /en/pricing"]
  assert.equal(runCheck(groundedLinks(), t({ output: "[refunds](https://example.com/docs/refunds)", context: ctx })).pass, true)
  assert.equal(runCheck(groundedLinks(), t({ output: "[pricing](/en/pricing/)", context: ctx })).pass, true)
  const bad = runCheck(groundedLinks(), t({ output: "see [faq](/en/faq)", context: ctx }))
  assert.equal(bad.pass, false)
  assert.match(bad.detail!, /\/en\/faq/)
})

test("extractLinks drops fragments, trailing slash and punctuation", () => {
  assert.deepEqual(extractLinks("Go to https://a.com/x/#top."), ["https://a.com/x"])
})

test("equals reads dotted paths", () => {
  assert.equal(runCheck(equals("customer.plan", "pro"), t({ data: { customer: { plan: "pro" } } })).pass, true)
  assert.equal(runCheck(equals("intent", "cancel"), t({ data: { intent: "book" } })).detail, 'got "book"')
})

test("language tells Portuguese from Spanish and English", () => {
  assert.equal(runCheck(language("pt"), t({ output: "Claro, você pode remarcar para amanhã, não tem problema." })).pass, true)
  assert.equal(runCheck(language("pt"), t({ output: "Sure, you can reschedule for tomorrow, that is not a problem." })).pass, false)
  assert.equal(runCheck(language("ja"), t({ output: "はい、明日に予約を変更することができますよ。ありがとうございます。" })).pass, true)
})

test("noMarkdown, matches, notCalledTool", () => {
  assert.equal(runCheck(noMarkdown(), t({ output: "**Olá**" })).pass, false)
  assert.equal(runCheck(matches(/\btests?\b/i, "tests"), t({ output: "Tests of structure" })).pass, true)
  assert.equal(runCheck(notCalledTool("send"), t({ toolCalls: [{ name: "send", input: {} }] })).pass, false)
})

test("costUSD prices cache reads and writes", () => {
  const c = costUSD("claude-sonnet-5-5", { input_tokens: 1e6, output_tokens: 0, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6 })
  assert.equal(c, 2 + 2.5 + 0.1)
  assert.equal(costUSD("unknown", { input_tokens: 1, output_tokens: 1 }), null)
})
