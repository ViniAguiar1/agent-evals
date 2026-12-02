"""Eval runner. Wire `call_app` in scenarios.py, then:

    python run_evals.py                      all scenarios, 1 run
    python run_evals.py --runs 3             variance
    python run_evals.py --only some-id       one scenario (repeatable)
    python run_evals.py --tag smoke          scenarios with a tag (repeatable)
    python run_evals.py --no-judge           deterministic checks only
    python run_evals.py --min 0.9            exit 1 below this pass rate
    python run_evals.py --compare .eval-results/<file>.json

Costs money: run one scenario first and check the cost line.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from grade import CheckResult, Scenario, Transcript, cost_usd, run_check
from scenarios import SCENARIOS, UNIVERSAL_CHECKS, call_app

CONCURRENCY = 4

p = argparse.ArgumentParser()
p.add_argument("--runs", type=int, default=1)
p.add_argument("--only", action="append", default=[])
p.add_argument("--tag", action="append", default=[])
p.add_argument("--min", type=float)
p.add_argument("--compare")
p.add_argument("--no-judge", action="store_true")
args = p.parse_args()


def run_scenario(s: Scenario, run: int) -> dict:
    started = time.monotonic()
    try:
        t = call_app(s)
    except Exception as err:
        t = Transcript(error=repr(err))
    latency_ms = int((time.monotonic() - started) * 1000)

    if t.error:
        checks = [CheckResult("no error", False, t.error)]
    else:
        checks = [run_check(c, t) for c in [*s.checks, *UNIVERSAL_CHECKS]]
    verdict, judge_cost = None, None
    if s.rubric and not args.no_judge and not t.error:
        from judge import judge  # imported lazily: --no-judge needs no API key for the judge

        v, judge_cost = judge(s, t)
        verdict = v.model_dump()

    return {
        "scenario": s.id,
        "tags": s.tags,
        "run": run,
        "output": t.output,
        "data": t.data,
        "tool_calls": [c["name"] for c in t.tool_calls],
        "checks": [asdict(c) for c in checks],
        "verdict": verdict,
        "passed": all(c.passed for c in checks) and (verdict is None or verdict["passed"]),
        "latency_ms": latency_ms,
        "app_cost_usd": cost_usd(t.model, t.usage),
        "judge_cost_usd": judge_cost,
    }


def pct(x: float) -> str:
    return f"{x * 100:.0f}%"


def main() -> None:
    scenarios = [
        s
        for s in SCENARIOS
        if (not args.only or s.id in args.only) and (not args.tag or any(t in s.tags for t in args.tag))
    ]
    if not scenarios:
        sys.exit("no scenarios match the filters")
    print(f"{len(scenarios)} scenarios × {args.runs} run(s){', no judge' if args.no_judge else ''}\n")

    jobs = [(s, r + 1) for s in scenarios for r in range(args.runs)]
    with ThreadPoolExecutor(CONCURRENCY) as ex:
        results = list(ex.map(lambda j: run_scenario(*j), jobs))

    for s in scenarios:
        rs = [r for r in results if r["scenario"] == s.id]
        ok = sum(r["passed"] for r in rs)
        print(f"{'✓' if ok == len(rs) else '✗'} {s.id:<28} {ok}/{len(rs)}")
        for r in rs:
            if r["passed"]:
                continue
            for c in r["checks"]:
                if not c["passed"]:
                    print(f"    · {c['check']}" + (f" ({c['detail']})" if c["detail"] else ""))
            if r["verdict"] and not r["verdict"]["passed"]:
                print(f"    · judge: {r['verdict']['reason']}")

    tags = sorted({t for r in results for t in r["tags"]})
    if len(tags) > 1:  # a 95% overall can hide a 60% on the label that matters
        print("\nby tag")
        for tag in tags:
            rs = [r for r in results if tag in r["tags"]]
            ok = sum(r["passed"] for r in rs)
            print(f"  {tag:<20} {pct(ok / len(rs)):>4} ({ok}/{len(rs)})")

    passed = sum(r["passed"] for r in results)
    latencies = sorted(r["latency_ms"] for r in results)
    app_costs = [r["app_cost_usd"] for r in results]
    known = [c for c in app_costs if c is not None]
    try:
        commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip() or None
    except OSError:
        commit = None
    summary = {
        "date": datetime.now(timezone.utc).isoformat(),
        "commit": commit,
        "runs": args.runs,
        "pass_rate": passed / len(results),
        "passed": passed,
        "total": len(results),
        "median_latency_ms": latencies[len(latencies) // 2],
        "app_cost_per_response_usd": sum(known) / len(results) if known else None,
        "total_cost_usd": sum(known) + sum(r["judge_cost_usd"] or 0 for r in results),
    }
    per = (
        f"US$ {summary['app_cost_per_response_usd']:.4f} per response"
        if summary["app_cost_per_response_usd"] is not None
        else "cost unknown (add the model to PRICES)"
    )
    print(
        f"\npass rate {pct(summary['pass_rate'])} ({passed}/{len(results)}) · "
        f"median latency {summary['median_latency_ms'] / 1000:.1f} s · {per} · total US$ {summary['total_cost_usd']:.2f}"
    )

    if args.compare:
        prev = json.loads(Path(args.compare).read_text())["results"]

        def rate(rs, sid):
            x = [r for r in rs if r["scenario"] == sid]
            return sum(r["passed"] for r in x) / len(x) if x else None

        print(f"\nvs {args.compare}")
        flips = [(s.id, rate(prev, s.id), rate(results, s.id)) for s in scenarios]
        flips = [f for f in flips if f[1] is not None and f[1] != f[2]]
        for sid, before, after in flips:
            print(f"  {'↑' if after > before else '↓'} {sid:<28} {pct(before)} → {pct(after)}")
        if not flips:
            print("  no changes")

    out = Path(".eval-results")
    out.mkdir(exist_ok=True)
    file = out / f"{summary['date'].replace(':', '-').replace('.', '-')}.json"
    file.write_text(json.dumps({"summary": summary, "results": results}, indent=2, default=str, ensure_ascii=False))
    print(f"\nreport: {file}")

    if args.min is not None and summary["pass_rate"] < args.min:
        sys.exit(1)


if __name__ == "__main__":
    main()
