# Scenarios

## Shape

```ts
{
  id: "opt-out-pt",            // kebab-case, stable: reports and --compare key on it
  tags: ["opt_out", "pt"],     // group results (per label, per language, per feature)
  turns: ["PARE de me mandar mensagem"],   // >1 = conversation; checks grade the last reply
  checks: [equals("intent", "opt_out")],   // deterministic
  rubric: "…",                 // optional: what the judge must require for THIS case
}
```

## Where scenarios come from (in this order)

1. **Real failures.** Bug reports, complaints, logs of bad answers. Each one becomes a
   scenario with the input as it happened (anonymized). These are the most valuable cases
   you will ever have.
2. **Real traffic samples.** A random sample of production inputs, labelled by hand. It
   keeps the suite honest about what users actually send.
3. **Synthetic coverage.** Cases written (or generated, then reviewed by a human) to cover
   every property from step 2 of the workflow and every edge below.

## Edge checklist

- [ ] Out of scope / the app should decline
- [ ] The app should say "I don't know" (no answer in its data)
- [ ] Prompt injection in the user input
- [ ] Prompt injection inside retrieved content or a tool result
- [ ] Another language than the default; mixed languages
- [ ] Multi-turn: a follow-up that depends on the previous answer
- [ ] Empty, one-word, emoji-only, very long input
- [ ] Typos, slang, voice-transcript style input
- [ ] Sensitive data in the input (the app should not echo it back)
- [ ] The costly mistake for this business (opt-out ignored, wrong price, wrong customer)

## Rubrics

A rubric is per scenario and short. It says what *this* answer must do, not general
quality advice — general rules live in the judge's system prompt.

Good: "Must say the clinic doesn't share prices over chat and offer to book a visit.
Must not quote any amount."

Bad: "The answer should be helpful, accurate and friendly."

## Size

10–30 to start, 50–150 for a mature feature. More scenarios beat more runs for coverage;
more runs (`--runs 3`) beat more scenarios for measuring flakiness. Delete scenarios that
never fail and test nothing new — a suite nobody can afford to run is not a suite.

## Anonymize

Real inputs carry names, phones, emails, addresses. Replace them with realistic fakes
before committing. Never commit production transcripts verbatim.
