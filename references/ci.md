# Evals in CI

## What runs where

| Where | What | Cost |
| --- | --- | --- |
| Every PR | grader unit tests (no model calls) | free |
| PRs touching prompt/tools/model | deterministic subset: `--no-judge --min 0.9` on a tagged smoke set | app cost only |
| Nightly / before release | full suite with judge, `--runs 2` | full |

Gate on deterministic checks; treat the judge as a report a human reads. A flaky judge
blocking merges teaches the team to ignore the eval.

## Secrets

The run needs model API keys (and whatever the app reads: a database, a search index). Use
the CI secret store, a read-only database role, and a spending limit on the key.

## Example (GitHub Actions)

```yaml
name: evals
on:
  pull_request:
    paths: ["src/agent/**", "prompts/**"]
jobs:
  smoke:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npm run eval -- --no-judge --tag smoke --min 0.9
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: eval-report, path: .eval-results/ }
```
