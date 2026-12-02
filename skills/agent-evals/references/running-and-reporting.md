# Running and reporting

## Runs

- **First run:** one scenario, one run (`--only <id> --runs 1`). Confirms the wiring and
  gives cost per response. Report it before running more.
- **Baseline:** full suite with `--runs 2` or `3`. LLM output varies; a single run can
  make a flaky scenario look solid or broken.
- **Concurrency:** 4 is a safe default; raise it only if rate limits allow.
- **Free run:** `--no-judge` runs only deterministic checks (the app still costs).

## What every report states

```
pass rate 93% (26/28) · median latency 10.7 s · US$ 0.032 per response · total US$ 1.23 (with judge)
```

- Pass rate with the denominator (scenarios × runs).
- Failures listed by scenario with the failing check's detail or the judge's reason.
- Median latency of the graded turn (not the whole conversation).
- App cost per response (what production pays) and total cost including the judge.
- Model ids for app and judge, date, and git commit of the code under test.

The JSON report in `.eval-results/` keeps every answer, check and verdict, so a failure can
be read without rerunning.

## Comparing runs

`--compare <previous.json>` lists scenarios that went pass→fail and fail→pass. Read every
flip: a "fix" that flips three other scenarios is not a fix.

## Triage buckets

Every failure goes into exactly one:

| Bucket | Signal | Fix |
| --- | --- | --- |
| **app** | the answer is wrong | prompt, tools, retrieval, model |
| **check** | answer right, deterministic check failed | widen/fix the check, say so |
| **judge** | answer right, judge failed it (or the reverse) | give the judge missing context, clarify the rule |
| **scenario** | the expectation itself was wrong | fix the scenario, say so |

Disclose every non-app fix next to the result. "96% after widening one regex that
rejected a correct answer" is a result; "96%" alone, after quietly editing graders, is not.

## Publishing a number

If the result goes public (README, site, deck): state the date, number of scenarios and
runs, judge model, and the baseline you started from. Keep the published snapshot in a
file you update by hand from the report — never compute it at build time from a run.
