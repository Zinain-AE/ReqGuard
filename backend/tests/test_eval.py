"""The Step 13 evaluation script runs end to end on 3 messages with the fake LLM and the fake similarity models."""

import json

from eval import run_eval
from tests.fake_llm import FakeLLM

DATASET = {
    "projects": [
        {
            "id": "t01",
            "name": "Tiny shop",
            "messages": [
                {
                    "id": "t01-m1", "source": "slack", "channel": "#shop", "author": "Client", "language": "en",
                    "sent_at": "2026-10-01T10:00:00+06:00",
                    "text": "Hello! Customers must be able to pay with bKash.",
                    "gold": [{"id": "t01-r1", "text": "Customers shall be able to pay with bKash.", "type": "functional",
                              "source_sentence": "Customers must be able to pay with bKash.", "vague_words": [],
                              "accepted": True}],
                },
                {
                    "id": "t01-m2", "source": "whatsapp", "channel": "Shop", "author": "Client", "language": "banglish",
                    "sent_at": "2026-10-02T10:00:00+06:00",
                    "text": "Checkout page ta taratari load hote hobe.",
                    "gold": [{"id": "t01-r2", "text": "The checkout page shall load quickly.", "type": "non_functional",
                              "nfr_category": "performance", "source_sentence": "Checkout page ta taratari load hote hobe.",
                              "vague_words": ["taratari"]}],
                },
                {
                    "id": "t01-m3", "source": "whatsapp", "channel": "Shop", "author": "Client", "language": "bn",
                    "sent_at": "2026-10-03T10:00:00+06:00",
                    "text": "গ্রাহকরা বিকাশ দিয়ে টাকা দিতে পারবে।",
                    "gold": [{"id": "t01-r3", "text": "Customers shall be able to pay with bKash.", "type": "functional",
                              "source_sentence": "গ্রাহকরা বিকাশ দিয়ে টাকা দিতে পারবে।", "vague_words": []}],
                },
            ],
            "duplicates": [["t01-r1", "t01-r3"]],
            "conflicts": [],
            "change_requests": [],
        }
    ]
}  # fmt: skip


def fake_llm() -> FakeLLM:
    """Answers each message with exactly its gold requirement."""
    fake = FakeLLM()
    fake.table = [
        {
            "match": g["source_sentence"],
            "requirements": [
                {"statement": g["text"], "type": g["type"], "nfr_category": g.get("nfr_category"), "confidence": 0.9}
            ],
        }
        for m in DATASET["projects"][0]["messages"]
        for g in m["gold"]
    ]
    fake.default_relation = "duplicate"
    return fake


def test_eval_runs_on_three_messages(tmp_path):
    results = run_eval.run(
        DATASET,
        llm=fake_llm(),
        modes=("llm", "fallback"),
        trace_gold=run_eval.load_json(run_eval.TRACE_GOLD),
        perf=False,
        out_dir=tmp_path,
    )

    saved = json.loads((tmp_path / "eval_results.json").read_text(encoding="utf-8"))
    assert set(saved["modes"]) == {"llm", "fallback"}
    report = (tmp_path / "eval_report.md").read_text(encoding="utf-8")
    assert "## 1. Requirement extraction" in report and "<!-- discussion:start -->" in report

    llm = results["modes"]["llm"]
    extraction = llm["extraction"]["overall"]
    assert (extraction["precision"], extraction["recall"], extraction["f1"]) == (1.0, 1.0, 1.0)
    assert extraction["type_accuracy"] == 1.0
    assert set(llm["extraction"]["by_language"]) == {"en", "banglish", "bn"}
    assert llm["llm"]["answered_by"] == {"fake-model": llm["llm"]["calls"]}

    # The vague word is found in the client's sentence, and the duplicate pair is confirmed by the fake LLM
    assert llm["validation"]["vague"]["overall"]["word_level"]["recall"] == 1.0
    assert llm["validation"]["pairs"]["overall"]["duplicate"]["recall"] == 1.0
    assert llm["trace"]["all_links"]["gold"] == 10

    fallback = results["modes"]["fallback"]
    assert "llm" not in fallback
    for scores in fallback["extraction"]["by_language"].values():
        for key in ("precision", "recall", "f1"):
            assert scores[key] is None or 0.0 <= scores[key] <= 1.0
    # The rule-based extraction keeps the client's sentence as the statement, so it still cites the right sentence;
    # the Bangla one has no cue word it knows ("দিতে পারবে"), so it is missed
    by_language = fallback["extraction"]["by_language"]
    assert (by_language["en"]["sentence_recall"], by_language["banglish"]["sentence_recall"]) == (1.0, 1.0)
    assert by_language["bn"]["sentence_recall"] == 0.0


def test_report_keeps_the_written_discussion(tmp_path):
    report = tmp_path / "eval_report.md"
    report.write_text(
        "old\n<!-- discussion:start -->\nOur own words.\n<!-- discussion:end -->\n", encoding="utf-8"
    )
    run_eval.run(DATASET, llm=fake_llm(), modes=("llm",), perf=False, out_dir=tmp_path)
    assert "Our own words." in report.read_text(encoding="utf-8")
