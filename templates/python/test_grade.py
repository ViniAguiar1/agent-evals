"""Graders are code: a broken grader silently passes everything. Keep these in CI.
Run with `python -m pytest test_grade.py` or `python test_grade.py`."""

from grade import (
    Transcript,
    cost_usd,
    equals,
    extract_links,
    grounded_links,
    language,
    matches,
    no_markdown,
    not_called_tool,
    run_check,
)


def test_grounded_links():
    ctx = ["See https://example.com/docs/refunds#window and /en/pricing"]
    assert run_check(grounded_links(), Transcript(output="[r](https://example.com/docs/refunds)", context=ctx)).passed
    assert run_check(grounded_links(), Transcript(output="[p](/en/pricing/)", context=ctx)).passed
    bad = run_check(grounded_links(), Transcript(output="see [faq](/en/faq)", context=ctx))
    assert not bad.passed and "/en/faq" in bad.detail


def test_extract_links():
    assert extract_links("Go to https://a.com/x/#top.") == ["https://a.com/x"]


def test_equals_dotted():
    assert run_check(equals("customer.plan", "pro"), Transcript(data={"customer": {"plan": "pro"}})).passed
    assert run_check(equals("intent", "cancel"), Transcript(data={"intent": "book"})).detail == 'got "book"'


def test_language():
    assert run_check(language("pt"), Transcript(output="Claro, você pode remarcar para amanhã, não tem problema.")).passed
    assert not run_check(language("pt"), Transcript(output="Sure, you can reschedule for tomorrow, that is not a problem.")).passed
    assert run_check(language("ja"), Transcript(output="はい、明日に予約を変更することができますよ。ありがとうございます。")).passed


def test_misc():
    assert not run_check(no_markdown(), Transcript(output="**Olá**")).passed
    assert run_check(matches(r"\btests?\b", "tests"), Transcript(output="Tests of structure")).passed
    assert not run_check(not_called_tool("send"), Transcript(tool_calls=[{"name": "send", "input": {}}])).passed


def test_cost():
    u = {"input_tokens": 1e6, "output_tokens": 0, "cache_creation_input_tokens": 1e6, "cache_read_input_tokens": 1e6}
    assert abs(cost_usd("claude-sonnet-5-5", u) - 4.6) < 1e-9
    assert cost_usd("unknown", u) is None


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ok")
