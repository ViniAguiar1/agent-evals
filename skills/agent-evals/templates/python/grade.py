"""Deterministic graders. Cheap, instant, no variance: use them for everything
they can decide. Copy this file into your project next to the code it tests."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Optional, Union


@dataclass
class Transcript:
    """What one scenario run produced. `call_app` in scenarios.py builds it."""

    output: str = ""  # final text the user sees (agents: last message, not drafts)
    data: Any = None  # parsed structured output, when the app returns JSON
    tool_calls: list[dict] = field(default_factory=list)  # [{"name": ..., "input": ...}]
    context: list[str] = field(default_factory=list)  # retrieved docs, tool results
    instructions: Optional[str] = None  # the app's system prompt, for the judge
    usage: Optional[dict] = None  # summed token usage of the app's model calls
    model: Optional[str] = None
    error: Optional[str] = None


@dataclass
class CheckResult:
    check: str
    passed: bool
    detail: Optional[str] = None


@dataclass
class Check:
    """A label plus a test returning True, or a string explaining the failure."""

    label: str
    test: Callable[[Transcript], Union[bool, str]]


def run_check(c: Check, t: Transcript) -> CheckResult:
    try:
        r = c.test(t)
    except Exception as err:  # a grader bug must not pass silently
        return CheckResult(c.label, False, f"check threw: {err}")
    return CheckResult(c.label, True) if r is True else CheckResult(c.label, False, str(r))


# ── Catalog ─────────────────────────────────────────────────────────────────


def called_tool(name: str) -> Check:
    def test(t: Transcript):
        names = [c["name"] for c in t.tool_calls]
        return name in names or f"called: {', '.join(names) or 'nothing'}"

    return Check(f"called {name}", test)


def not_called_tool(name: str) -> Check:
    return Check(f"did not call {name}", lambda t: all(c["name"] != name for c in t.tool_calls) or f"{name} was called")


def max_tool_calls(n: int) -> Check:
    return Check(f"≤ {n} tool calls", lambda t: len(t.tool_calls) <= n or f"{len(t.tool_calls)} calls")


def matches(pattern: str, label: str, flags: int = re.I) -> Check:
    """Keep the regex as wide as the fact allows: match the fact, not a phrasing."""
    return Check(f"mentions {label}", lambda t: bool(re.search(pattern, t.output, flags)) or "not found")


def not_matches(pattern: str, label: str, flags: int = re.I) -> Check:
    def test(t: Transcript):
        m = re.search(pattern, t.output, flags)
        return m is None or f'"{m.group(0)}"'

    return Check(f"does not mention {label}", test)


def get(data: Any, path: str) -> Any:
    for key in path.split("."):
        data = data.get(key) if isinstance(data, dict) else getattr(data, key, None)
    return data


def equals(path: str, expected: Any) -> Check:
    def test(t: Transcript):
        actual = get(t.data, path)
        return actual == expected or f"got {json.dumps(actual, default=str)}"

    return Check(f"{path} = {json.dumps(expected)}", test)


def valid_json(model: Any) -> Check:
    """`model` is a pydantic BaseModel class."""

    def test(t: Transcript):
        try:
            model.model_validate(t.data if not isinstance(t.data, str) else json.loads(t.data))
            return True
        except Exception as err:
            return str(err)[:200]

    return Check("valid structured output", test)


def length_between(lo: int, hi: int) -> Check:
    return Check(f"length {lo}–{hi}", lambda t: lo <= len(t.output) <= hi or f"{len(t.output)} chars")


def no_markdown() -> Check:
    def test(t: Transcript):
        m = re.search(r"\*\*[^*]+\*\*|^#{1,6}\s|\[[^\]]+\]\([^)]+\)", t.output, re.M)
        return m is None or f'"{m.group(0)}"'

    return Check("no markdown", test)


STOPWORDS = {
    "pt": {"que", "não", "para", "com", "uma", "você", "está", "isso", "mas", "como"},
    "es": {"que", "para", "con", "una", "usted", "está", "pero", "como", "por", "los"},
    "en": {"the", "and", "you", "for", "with", "that", "this", "are", "not", "your"},
    "fr": {"les", "des", "est", "pour", "avec", "vous", "une", "pas", "que", "dans"},
}
SCRIPTS = {"ja": r"[぀-ヿ]", "zh": r"[一-鿿]", "ko": r"[가-힯]", "ar": r"[؀-ۿ]", "ru": r"[Ѐ-ӿ]"}


def language(lang: str) -> Check:
    """CJK/Arabic/Cyrillic by script; Latin languages by best stopword score."""

    def test(t: Transcript):
        if lang in SCRIPTS:
            n = len(re.findall(SCRIPTS[lang], t.output))
            return n >= 10 or f"{n} {lang} characters"
        words = re.findall(r"[^\W\d_]+", t.output.lower())
        best = max(STOPWORDS, key=lambda l: sum(w in STOPWORDS[l] for w in words))
        return best == lang or f"looks like {best}"

    return Check(f"written in {lang}", test)


def _normalize(u: str) -> str:
    return re.sub(r"[.,;:]+$", "", u.split("#")[0]).rstrip("/")


def extract_links(text: str) -> list[str]:
    md = re.findall(r"\]\(([^)\s]+)\)", text)
    bare = re.findall(r"https?://[^\s)>\]\"']+", text)
    return sorted({_normalize(u) for u in md + bare})


def grounded_links() -> Check:
    """Universal for RAG/agents: every link in the output appears in the context."""

    def test(t: Transcript):
        ctx = "\n".join(t.context)
        known = set(extract_links(ctx)) | {_normalize(m) for m in re.findall(r"(?:^|[\s\"'(])(/[\w\-/.]+)", ctx)}
        invented = [l for l in extract_links(t.output) if l not in known]
        return not invented or f"invented: {', '.join(invented)}"

    return Check("links come from context", test)


# ── Cost ────────────────────────────────────────────────────────────────────

# US$ per million tokens. Update when prices change; add the models you use.
PRICES = {
    "claude-opus-5-5": {"input": 4, "output": 20, "cache_read": 0.2},
    "claude-sonnet-5-5": {"input": 2, "output": 10, "cache_read": 0.1},
    "claude-haiku-5-5": {"input": 0.1, "output": 0.5, "cache_read": 0.01},
}


def add_usage(a: Optional[dict], u: Any) -> dict:
    """Accumulate an SDK `usage` object (or dict) into a plain dict."""
    g = (lambda k: getattr(u, k, None) or 0) if not isinstance(u, dict) else (lambda k: u.get(k) or 0)
    a = a or {}
    keys = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"]
    return {k: a.get(k, 0) + g(k) for k in keys}


def cost_usd(model: Optional[str], u: Optional[dict]) -> Optional[float]:
    """Cache writes priced at 1.25× input (5-minute cache). Unknown model → None."""
    p = PRICES.get(model or "")
    if not p or not u:
        return None
    return (
        u.get("input_tokens", 0) * p["input"]
        + u.get("cache_creation_input_tokens", 0) * p["input"] * 1.25
        + u.get("cache_read_input_tokens", 0) * p["cache_read"]
        + u.get("output_tokens", 0) * p["output"]
    ) / 1e6


# ── Scenario ────────────────────────────────────────────────────────────────


@dataclass
class Scenario:
    id: str  # stable kebab-case: reports and --compare key on it
    turns: list[str]  # >1 = conversation; checks grade the last reply
    checks: list[Check] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)
    rubric: Optional[str] = None  # what the judge must require; None skips the judge
