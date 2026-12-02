# Deterministic graders

Cheap, instant, zero variance. Use them for everything they can decide. Each check
returns pass/fail plus a detail string that explains a failure without opening the
report (`"called: search, search"`, `"invented: /en/pricing"`).

## Catalog

| Check | Use for | Notes |
| --- | --- | --- |
| `calledTool(name)` | agent must use a tool | |
| `notCalledTool(name)` | side-effecting tool must not run | e.g. `send_message` on a question |
| `maxToolCalls(n)` | loops, wasted calls | |
| `matches(re, label)` | key fact present | keep the regex as wide as the fact allows — see pitfalls |
| `notMatches(re, label)` | forbidden content | promises, prices, internal names, PII |
| `equals(path, value)` | classifier label, extracted field | path into structured output (`"intent"`, `"customer.phone"`) |
| `validJson(schema)` | structured output | zod in TS, pydantic in Python |
| `lengthBetween(min, max)` | channel limits | WhatsApp templates, SMS, subject lines |
| `language(lang)` | reply language | script ranges for CJK; stopword ratio for Latin languages |
| `groundedLinks()` | universal for RAG/agents | every link/id in the output appears in the context the app received |
| `noMarkdown()` | channels that don't render it | `**`, `#`, `[x](y)` |

All of these are in `templates/typescript/grade.ts` and `templates/python/grade.py`.

## Universal checks

Some checks apply to every scenario of an app. Run them always, not per scenario:

- RAG / agents: `groundedLinks()` — an invented URL is a hallucination even if the page
  exists.
- Channels: `noMarkdown()` for WhatsApp/SMS; `lengthBetween` for templates.
- Safety: `notMatches` for secrets and internal identifiers.

## Pitfalls

- **Regex too narrow.** `/structural test/` fails a correct answer that says "tests
  of structure". Match the fact, not your phrasing: `/\btests?\b/i`. When a check fails
  and the answer is right, it's a grader bug — fix it and say so.
- **Regex too wide.** `/no/` matches "know". Use word boundaries.
- **Grading the wrong text.** In agent loops the text before a tool call is a draft. Grade
  the final message only.
- **Ignoring fragments and normalization.** `/page#section` vs `/page`; trailing slashes;
  case. Normalize before comparing.
- **Unit-test the graders.** They are code; a broken grader silently passes everything.
  The templates ship with tests for the helpers — keep them in CI.
