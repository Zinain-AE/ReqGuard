"""ReqGuard evaluation (BUILD_PLAN Step 13). Runs the real pipeline on the labelled set in eval/data/.

    cd backend
    .venv/Scripts/python -m eval.run_eval                 # LLM and fallback modes, timings without the LLM
    .venv/Scripts/python -m eval.run_eval --perf-llm      # also time the pipeline with the real LLM
    .venv/Scripts/python -m eval.run_eval --mode fallback --skip-perf   # offline, no LLM calls

What it measures (see eval/README.md):
- Extraction: messages -> app.nlp.extraction.extract_requirements; extracted statements matched one to one with the
  gold ones by embedding cosine >= --threshold (0.8, fixed before the run). P / R / F1, type accuracy, a
  language-independent source-sentence score, and a sensitivity table (reported, not used to pick a value).
- Validation: the gold requirements -> app.nlp.validate.validate_project (word rules + pair checks with embeddings,
  NLI and the LLM confirmation). P / R for vague wording, duplicates, conflicts and change requests.
- Traceability: approved requirements + tests/fixtures/repo -> app.code.analyze.analyze (explicit links and AI
  suggestions). P / R of the recovered links against data/trace_gold.json.
- Every result per language (en / banglish / bn), for mode "llm" (the LLM_CHAIN in backend/.env) and mode "fallback"
  (no LLM: rule-based extraction, unconfirmed pair findings, unchecked link suggestions).
- NFR-01 timings: 200 synthetic messages, and a synthetic 500-file Python repository (eval/synthetic.py).

Every run uses its own in-memory SQLite database; the configured DATABASE_URL is never touched. No app code or
threshold is changed by this script.
"""

import argparse
import json
import logging
import subprocess
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:  # run as a script: python eval/run_eval.py
    sys.path.insert(0, str(BACKEND_DIR))

import numpy as np  # noqa: E402
from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.models  # noqa: E402, F401  (registers the models)
from app.ai.llm import LLMNotConfiguredError, get_llm  # noqa: E402
from app.code.analyze import analyze  # noqa: E402
from app.code.github import CommitInfo, CommitPage, PullInfo  # noqa: E402
from app.code.parser import parse_tarball  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.db import Base  # noqa: E402
from app.core.timing import timed  # noqa: E402
from app.models import (  # noqa: E402
    Message,
    Project,
    Repository,
    Requirement,
    RequirementApproval,
    RequirementSource,
    RequirementVersion,
    TraceLink,
    User,
)
from app.models.requirement import requirement_code  # noqa: E402
from app.nlp import nli, pair_checks, similarity  # noqa: E402
from app.nlp.extraction import extract_requirements  # noqa: E402
from app.nlp.validate import validate_project  # noqa: E402
from eval import synthetic  # noqa: E402

logger = logging.getLogger("eval")

EVAL_DIR = Path(__file__).resolve().parent
DATA = EVAL_DIR / "data" / "conversations.json"
TRACE_GOLD = EVAL_DIR / "data" / "trace_gold.json"
RESULTS = EVAL_DIR / "results"
LANGUAGES = ("en", "banglish", "bn")
LANGUAGE_NAMES = {"en": "English", "banglish": "Banglish", "bn": "Bangla"}

# Fixed before the run (BUILD_PLAN Step 13). The sweep is reported only to show how much the numbers depend on it.
MATCH_THRESHOLD = 0.8
SWEEP = (0.6, 0.7, 0.8, 0.9)
PAIR_KINDS = ("duplicate", "conflict", "change_request")
NO_LLM_REASON = "No LLM in this evaluation mode (fallback)."
T0 = datetime(2026, 11, 10, 9, 0, tzinfo=UTC)

DISCUSSION_START = "<!-- discussion:start -->"
DISCUSSION_END = "<!-- discussion:end -->"


# ---------- dataset ----------


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def check_dataset(data: dict) -> None:
    """Fail early on a labelling mistake: a source sentence not in its message, an unknown id, a bad language."""
    seen: set[str] = set()
    for project in data["projects"]:
        gold_ids = set()
        for m in project["messages"]:
            if m["language"] not in LANGUAGES:
                raise ValueError(f"{m['id']}: unknown language {m['language']!r}")
            for g in m["gold"]:
                if g["id"] in seen:
                    raise ValueError(f"duplicate gold id {g['id']}")
                seen.add(g["id"])
                gold_ids.add(g["id"])
                if g["source_sentence"] not in m["text"]:
                    raise ValueError(f"{g['id']}: source_sentence is not part of message {m['id']}")
                if g["type"] not in ("functional", "non_functional"):
                    raise ValueError(f"{g['id']}: bad type {g['type']!r}")
                for word in g.get("vague_words", []):
                    if _norm(word) not in _norm(g["source_sentence"]):
                        raise ValueError(f"{g['id']}: vague word {word!r} is not in the source sentence")
        for kind in ("duplicates", "conflicts", "change_requests"):
            for older, newer in project.get(kind, []):
                if older not in gold_ids or newer not in gold_ids:
                    raise ValueError(f"{project['id']} {kind}: unknown id in {[older, newer]}")


def dataset_stats(data: dict) -> dict:
    messages = [m for p in data["projects"] for m in p["messages"]]
    gold = [(m["language"], g) for m in messages for g in m["gold"]]
    return {
        "projects": len(data["projects"]),
        "messages": len(messages),
        "messages_by_language": dict(Counter(m["language"] for m in messages)),
        "messages_without_requirements": sum(1 for m in messages if not m["gold"]),
        "gold_requirements": len(gold),
        "gold_by_language": dict(Counter(lang for lang, _ in gold)),
        "gold_non_functional": sum(1 for _, g in gold if g["type"] == "non_functional"),
        "gold_with_vague_words": sum(1 for _, g in gold if g.get("vague_words")),
        "gold_vague_words": sum(len(g.get("vague_words", [])) for _, g in gold),
        "duplicates": sum(len(p.get("duplicates", [])) for p in data["projects"]),
        "conflicts": sum(len(p.get("conflicts", [])) for p in data["projects"]),
        "change_requests": sum(len(p.get("change_requests", [])) for p in data["projects"]),
    }


# ---------- helpers ----------


def _norm(text: str) -> str:
    return unicodedata.normalize("NFC", text).casefold().strip()


def prf(tp: int, predicted: int, gold: int) -> dict:
    precision = tp / predicted if predicted else None
    recall = tp / gold if gold else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision is not None and recall is not None and precision + recall
        else (0.0 if precision is not None and recall is not None else None)
    )
    return {"tp": tp, "predicted": predicted, "gold": gold, "precision": precision, "recall": recall, "f1": f1}


def new_db() -> Session:
    """A fresh in-memory SQLite database with every table, like tests/conftest.py."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()


def new_user(db: Session) -> User:
    user = User(name="Evaluation", email="eval@example.com", password_hash="not-a-real-hash")
    db.add(user)
    db.flush()
    return user


def add_messages(db: Session, project: Project, messages: list[dict]) -> dict[str, Message]:
    rows = {}
    for m in messages:
        row = Message(
            project_id=project.id,
            source=m["source"],
            external_id=m["id"],
            channel=m["channel"],
            author=m["author"],
            sent_at=datetime.fromisoformat(m["sent_at"]),
            text=m["text"],
            raw={"eval_id": m["id"]},
        )
        db.add(row)
        rows[m["id"]] = row
    db.flush()
    return rows


class RecordingLLM:
    """Passes every call to the real client and records the prompt, the model that answered and the time."""

    def __init__(self, inner):
        self.inner = inner
        self.last_model: str | None = None
        self.calls: list[dict] = []

    def complete_json(self, prompt_name, variables, schema, **options):
        started = time.perf_counter()
        try:
            answer = self.inner.complete_json(prompt_name, variables, schema, **options)
        except Exception as exc:
            self.calls.append(
                {"prompt": prompt_name, "seconds": time.perf_counter() - started, "model": None, "error": str(exc)[:200]}
            )
            raise
        self.last_model = self.inner.last_model
        self.calls.append({"prompt": prompt_name, "seconds": time.perf_counter() - started, "model": self.last_model})
        return answer

    def summary(self) -> dict:
        by_prompt: dict[str, dict] = {}
        for call in self.calls:
            entry = by_prompt.setdefault(call["prompt"], {"calls": 0, "errors": 0, "seconds": []})
            entry["calls"] += 1
            entry["errors"] += call["model"] is None
            entry["seconds"].append(call["seconds"])
        for entry in by_prompt.values():
            seconds = entry.pop("seconds")
            entry["mean_seconds"] = sum(seconds) / len(seconds)
            entry["max_seconds"] = max(seconds)
        return {
            "calls": len(self.calls),
            "errors": sum(1 for c in self.calls if c["model"] is None),
            "answered_by": dict(Counter(c["model"] for c in self.calls if c["model"])),
            "error_messages": sorted({c["error"] for c in self.calls if c["model"] is None})[:5],
            "by_prompt": by_prompt,
        }


def _vectors(embedder, texts: list[str]) -> np.ndarray:
    if not texts:
        return np.zeros((0, 1), dtype=np.float32)
    vectors = np.asarray(embedder.encode(texts), dtype=np.float32)
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    return vectors / np.where(norms == 0, 1, norms)


def greedy_match(scores: np.ndarray, threshold: float) -> list[tuple[int, int, float]]:
    """One-to-one (row, column, score) pairs, best score first, each at or above `threshold`."""
    if scores.size == 0:
        return []
    pairs = sorted(
        ((float(scores[i, j]), i, j) for i, j in zip(*np.nonzero(scores >= threshold), strict=True)), reverse=True
    )
    used_rows, used_cols, matches = set(), set(), []
    for score, i, j in pairs:
        if i not in used_rows and j not in used_cols:
            used_rows.add(i)
            used_cols.add(j)
            matches.append((int(i), int(j), score))
    return matches


# ---------- extraction ----------


def _overlaps(a: str, b: str) -> bool:
    a, b = _norm(a), _norm(b)
    return a == b or a in b or b in a


def run_extraction(data: dict, llm) -> dict:
    """Extract from every project's messages, then compare with the gold requirements."""
    db = new_db()
    user = new_user(db)
    embedder = similarity.get_embedder()
    gold_items: list[dict] = []
    extracted: list[dict] = []
    runs = Counter()
    started = time.perf_counter()
    for p in data["projects"]:
        project = Project(name=p["name"], owner_id=user.id)
        db.add(project)
        db.flush()
        rows = add_messages(db, project, p["messages"])
        db.commit()
        language_of = {rows[m["id"]].id: m["language"] for m in p["messages"]}
        while True:  # one call reads at most 100 messages, like one click on "Extract requirements"
            result = extract_requirements(db, project, llm, llm_unavailable_reason=None if llm else NO_LLM_REASON)
            runs["runs"] += 1
            runs["llm_calls"] += result.llm_calls
            runs["rule_based_batches"] += result.rule_based_batches
            runs["requirements_created"] += result.requirements_created
            if result.ai_error and llm is not None:
                runs[f"ai_error: {result.ai_error[:120]}"] += 1
            if result.messages_remaining == 0 or result.messages_processed == 0:
                break
        for m in p["messages"]:
            for g in m["gold"]:
                gold_items.append({**g, "project": p["id"], "message": m["id"], "language": m["language"]})
        requirements = db.scalars(select(Requirement).where(Requirement.project_id == project.id)).all()
        for r in requirements:
            source = r.sources[0]
            extracted.append(
                {
                    "project": p["id"],
                    "code": r.code,
                    "statement": r.current.statement,
                    "type": r.current.type,
                    "ai_model": r.current.ai_model,
                    "language": language_of[source.message_id],
                    "message": next(m["id"] for m in p["messages"] if rows[m["id"]].id == source.message_id),
                    "source_sentences": [s.source_sentence for s in r.sources],
                }
            )
    seconds = time.perf_counter() - started

    # Embedding match per project, one to one
    sweep: dict[float, list[tuple[int, int, float]]] = {t: [] for t in SWEEP}
    best_for_gold: dict[int, tuple[float, int | None]] = {}
    best_for_extracted: dict[int, tuple[float, int | None]] = {}
    gold_by_project = defaultdict(list)
    extracted_by_project = defaultdict(list)
    for i, g in enumerate(gold_items):
        gold_by_project[g["project"]].append(i)
    for j, e in enumerate(extracted):
        extracted_by_project[e["project"]].append(j)
    for project_id in {g["project"] for g in gold_items} | {e["project"] for e in extracted}:
        gi, ej = gold_by_project[project_id], extracted_by_project[project_id]
        if not gi or not ej:
            for i in gi:
                best_for_gold[i] = (0.0, None)
            for j in ej:
                best_for_extracted[j] = (0.0, None)
            continue
        scores = _vectors(embedder, [gold_items[i]["text"] for i in gi]) @ _vectors(
            embedder, [extracted[j]["statement"] for j in ej]
        ).T
        for a, i in enumerate(gi):
            b = int(scores[a].argmax())
            best_for_gold[i] = (float(scores[a, b]), ej[b])
        for b, j in enumerate(ej):
            a = int(scores[:, b].argmax())
            best_for_extracted[j] = (float(scores[a, b]), gi[a])
        for threshold in SWEEP:
            sweep[threshold] += [(gi[a], ej[b], s) for a, b, s in greedy_match(scores, threshold)]

    matches = sweep[MATCH_THRESHOLD] if MATCH_THRESHOLD in sweep else []
    matched_gold = {i: (j, s) for i, j, s in matches}
    matched_extracted = {j for _, j, _ in matches}

    def scores_for(lang: str | None) -> dict:
        g_idx = [i for i, g in enumerate(gold_items) if lang is None or g["language"] == lang]
        e_idx = [j for j, e in enumerate(extracted) if lang is None or e["language"] == lang]
        # Precision counts extracted items of this language that matched; recall, gold items of it that matched
        tp_p = sum(1 for j in e_idx if j in matched_extracted)
        tp_r = sum(1 for i in g_idx if i in matched_gold)
        out = prf(tp_r, len(e_idx), len(g_idx))
        out["precision"] = tp_p / len(e_idx) if e_idx else None
        p, r = out["precision"], out["recall"]
        out["f1"] = 2 * p * r / (p + r) if p is not None and r is not None and p + r else (0.0 if p is not None and r is not None else None)
        typed = [(i, j) for i, (j, _) in matched_gold.items() if i in set(g_idx)]
        out["type_accuracy"] = (
            sum(1 for i, j in typed if gold_items[i]["type"] == extracted[j]["type"]) / len(typed) if typed else None
        )
        # Language-independent: does the item cite the gold item's source sentence (same message)?
        hit_extracted = sum(
            1
            for j in e_idx
            if any(
                g["message"] == extracted[j]["message"] and any(_overlaps(g["source_sentence"], s) for s in extracted[j]["source_sentences"])
                for g in gold_items
            )
        )
        hit_gold = sum(
            1
            for i in g_idx
            if any(
                e["message"] == gold_items[i]["message"] and any(_overlaps(gold_items[i]["source_sentence"], s) for s in e["source_sentences"])
                for e in extracted
            )
        )
        out["sentence_precision"] = hit_extracted / len(e_idx) if e_idx else None
        out["sentence_recall"] = hit_gold / len(g_idx) if g_idx else None
        return out

    sensitivity = {}
    for threshold, pairs in sweep.items():
        sensitivity[str(threshold)] = prf(len(pairs), len(extracted), len(gold_items))

    misses = [
        {
            "gold": g["id"],
            "language": g["language"],
            "text": g["text"],
            "best_cosine": round(best_for_gold.get(i, (0.0, None))[0], 3),
            "best_extracted": extracted[best_for_gold[i][1]]["statement"] if best_for_gold.get(i, (0, None))[1] is not None else None,
        }
        for i, g in enumerate(gold_items)
        if i not in matched_gold
    ]
    false_positives = [
        {
            "project": e["project"],
            "language": e["language"],
            "statement": e["statement"],
            "source": e["source_sentences"][0],
            "best_cosine": round(best_for_extracted.get(j, (0.0, None))[0], 3),
            "best_gold": gold_items[best_for_extracted[j][1]]["text"] if best_for_extracted.get(j, (0, None))[1] is not None else None,
        }
        for j, e in enumerate(extracted)
        if j not in matched_extracted
    ]
    type_errors = [
        {"gold": gold_items[i]["id"], "text": gold_items[i]["text"], "gold_type": gold_items[i]["type"], "extracted_type": extracted[j]["type"]}
        for i, (j, _) in matched_gold.items()
        if gold_items[i]["type"] != extracted[j]["type"]
    ]
    db.close()
    return {
        "seconds": round(seconds, 2),
        "runs": dict(runs),
        "written_by": dict(Counter(e["ai_model"] for e in extracted)),
        "overall": scores_for(None),
        "by_language": {lang: scores_for(lang) for lang in LANGUAGES},
        "sensitivity": sensitivity,
        "misses": misses,
        "false_positives": false_positives,
        "type_errors": type_errors,
    }


# ---------- validation ----------


def run_validation(data: dict, llm) -> dict:
    """Store the gold requirements as AI suggestions (accepted where labelled) and run every validation check."""
    db = new_db()
    user = new_user(db)
    gold_of: dict[int, dict] = {}  # requirement id -> gold item with its language
    started = time.perf_counter()
    unavailable = []
    for p in data["projects"]:
        project = Project(name=p["name"], owner_id=user.id)
        db.add(project)
        db.flush()
        rows = add_messages(db, project, p["messages"])
        number = 0
        created = []
        for m in p["messages"]:
            for g in m["gold"]:
                number += 1
                requirement = Requirement(
                    project_id=project.id,
                    number=number,
                    code=requirement_code(number),
                    origin="ai",
                    status="accepted" if g.get("accepted") else "suggested",
                    versions=[
                        RequirementVersion(
                            version=1,
                            statement=g["text"],
                            type=g["type"],
                            nfr_category=g.get("nfr_category") if g["type"] == "non_functional" else None,
                            actor="",
                            confidence=1.0,
                            ai_model="gold",
                            origin="ai",
                        )
                    ],
                    sources=[RequirementSource(message_id=rows[m["id"]].id, source_sentence=g["source_sentence"])],
                )
                db.add(requirement)
                created.append((requirement, {**g, "language": m["language"], "project": p["id"]}))
        project.requirement_counter = number
        db.flush()
        gold_of.update({r.id: g for r, g in created})
        with timed(f"eval validate {p['id']}"):
            result = validate_project(db, project, llm=llm)
        if result.similarity_unavailable_reason:
            unavailable.append(result.similarity_unavailable_reason)
        db.commit()
    seconds = time.perf_counter() - started

    requirements = db.scalars(select(Requirement)).all()
    vague_pred_words: dict[str, set[str]] = defaultdict(set)
    vague_pred_any: set[str] = set()
    pairs_pred: dict[str, set[frozenset]] = {k: set() for k in PAIR_KINDS}
    pair_newer: dict[frozenset, str] = {}
    confirmation = Counter()
    for r in requirements:
        g = gold_of[r.id]
        for f in r.findings:
            if f.category == "vague":
                vague_pred_any.add(g["id"])
                if _norm(f.evidence) in _norm(g["source_sentence"]):
                    vague_pred_words[g["id"]].add(_norm(f.evidence))
            elif f.category in PAIR_KINDS and f.related_requirement_id in gold_of:
                pair = frozenset((g["id"], gold_of[f.related_requirement_id]["id"]))
                pairs_pred[f.category].add(pair)
                pair_newer[pair] = g["id"]
                confirmation[f"{f.category}:{f.confirmation}"] += 1

    gold_list = list(gold_of.values())
    language = {g["id"]: g["language"] for g in gold_list}

    def vague_scores(lang: str | None) -> dict:
        items = [g for g in gold_list if lang is None or g["language"] == lang]
        gold_any = {g["id"] for g in items if g.get("vague_words")}
        pred_any = {g["id"] for g in items} & vague_pred_any
        gold_words = {(g["id"], _norm(w)) for g in items for w in g.get("vague_words", [])}
        pred_words = {(g["id"], w) for g in items for w in vague_pred_words[g["id"]]}
        return {
            "requirement_level": prf(len(gold_any & pred_any), len(pred_any), len(gold_any)),
            "word_level": prf(len(gold_words & pred_words), len(pred_words), len(gold_words)),
        }

    gold_pairs = {
        "duplicate": {frozenset(x) for p in data["projects"] for x in p.get("duplicates", [])},
        "conflict": {frozenset(x) for p in data["projects"] for x in p.get("conflicts", [])},
        "change_request": {frozenset(x) for p in data["projects"] for x in p.get("change_requests", [])},
    }
    gold_newer = {
        frozenset(x): x[1] for p in data["projects"] for k in ("duplicates", "conflicts", "change_requests") for x in p.get(k, [])
    }

    def pair_scores(lang: str | None) -> dict:
        def keep(pair: frozenset, newer: dict) -> bool:
            return lang is None or language[newer.get(pair, sorted(pair)[-1])] == lang

        out = {}
        for kind in PAIR_KINDS:
            gold = {x for x in gold_pairs[kind] if keep(x, gold_newer)}
            pred = {x for x in pairs_pred[kind] if keep(x, pair_newer)}
            out[kind] = prf(len(gold & pred), len(pred), len(gold))
        gold_any = {x for k in PAIR_KINDS for x in gold_pairs[k] if keep(x, gold_newer)}
        pred_any = {x for k in PAIR_KINDS for x in pairs_pred[k] if keep(x, pair_newer)}
        out["any_pair_issue"] = prf(len(gold_any & pred_any), len(pred_any), len(gold_any))
        return out

    text_of = {g["id"]: g["text"] for g in gold_list}
    pair_errors = []
    for kind in PAIR_KINDS:
        for pair in sorted(pairs_pred[kind] - gold_pairs[kind], key=sorted):
            actual = next((k for k in PAIR_KINDS if pair in gold_pairs[k]), None)
            pair_errors.append({"error": "false_positive", "predicted": kind, "gold": actual, "pair": [text_of[x] for x in sorted(pair)]})
        for pair in sorted(gold_pairs[kind] - pairs_pred[kind], key=sorted):
            got = next((k for k in PAIR_KINDS if pair in pairs_pred[k]), None)
            if got is None:
                pair_errors.append({"error": "missed", "predicted": None, "gold": kind, "pair": [text_of[x] for x in sorted(pair)]})
    vague_errors = []
    for g in gold_list:
        gold_words = {_norm(w) for w in g.get("vague_words", [])}
        predicted = vague_pred_words[g["id"]]
        if gold_words != predicted or (g["id"] in vague_pred_any) != bool(gold_words):
            vague_errors.append(
                {
                    "gold": g["id"],
                    "language": g["language"],
                    "source": g["source_sentence"],
                    "gold_words": sorted(gold_words),
                    "found_in_source": sorted(predicted),
                    "flagged": g["id"] in vague_pred_any,
                }
            )
    db.close()
    return {
        "seconds": round(seconds, 2),
        "similarity_unavailable": sorted(set(unavailable)),
        "vague": {"overall": vague_scores(None), "by_language": {lang: vague_scores(lang) for lang in LANGUAGES}},
        "pairs": {"overall": pair_scores(None), "by_language": {lang: pair_scores(lang) for lang in LANGUAGES}},
        "pair_findings_by_confirmation": dict(confirmation),
        "pair_errors": pair_errors,
        "vague_errors": vague_errors,
    }


# ---------- traceability ----------


class OfflineGitHub:
    """The parts of app.code.github.GitHubClient that analyze() uses, served from memory (no network)."""

    def __init__(
        self,
        tarballs: dict[str, bytes],
        commits: list[CommitInfo],
        files: dict[str, list[str]],
        pulls: list[PullInfo],
        branches: list[tuple[str, str]],
    ):
        self.tarballs = tarballs
        self.commits = commits  # newest first
        self.files = files
        self.pulls = pulls
        self.branches = branches
        self.remaining = 5000
        self.requests = 0

    @property
    def head(self) -> str:
        return self.commits[0].sha

    def branch_head(self, branch: str) -> str:
        return self.head

    def list_new_commits(self, branch: str, known: set[str], limit: int) -> CommitPage:
        new = []
        for commit in self.commits:
            if commit.sha in known:
                return CommitPage(new, reached_known=True)
            new.append(commit)
            if len(new) >= limit:
                break
        return CommitPage(new, reached_known=False)

    def commit_files(self, sha: str) -> list[str]:
        return list(self.files.get(sha, []))

    def budget_left(self, reserve: int = 0) -> bool:
        return True

    def list_pulls_since(self, cursor: datetime | None) -> list[PullInfo]:
        if cursor is not None and cursor.tzinfo is None:
            cursor = cursor.replace(tzinfo=UTC)
        return [p for p in self.pulls if cursor is None or (p.updated_at and p.updated_at > cursor)]

    def list_branches(self) -> list[tuple[str, str]]:
        return list(self.branches)

    def download_tarball(self, sha: str, max_bytes: int) -> bytes:
        return self.tarballs[sha]


def approved_requirements(db: Session, project: Project, user: User, statements: list[str]) -> list[Requirement]:
    """Requirements REQ-001... with the given statements, accepted and approved by the team lead."""
    out = []
    for number, statement in enumerate(statements, 1):
        requirement = Requirement(
            project_id=project.id,
            number=number,
            code=requirement_code(number),
            origin="ai",
            status="accepted",
            versions=[RequirementVersion(version=1, statement=statement, type="functional", actor="", origin="ai")],
            approvals=[RequirementApproval(version=1, approved_by_id=user.id, approved_at=T0)],
        )
        db.add(requirement)
        out.append(requirement)
    project.requirement_counter = len(statements)
    db.flush()
    return out


def run_trace(gold: dict, llm) -> dict:
    from tests.repo_fixture import sample_tarball  # the sample repository, shared with the Step 10 tests

    db = new_db()
    user = new_user(db)
    project = Project(name="acme shop", owner_id=user.id)
    db.add(project)
    db.flush()
    requirements = approved_requirements(db, project, user, [r["statement"] for r in gold["requirements"]])
    shas = {c["key"]: synthetic.sha(c["key"]) for c in gold["commits"]}
    commits = [
        CommitInfo(shas[c["key"]], c["message"], "dev", T0 + timedelta(hours=c["hours"]))
        for c in sorted(gold["commits"], key=lambda c: -c["hours"])
    ]
    pulls = [
        PullInfo(
            number=p["number"],
            title=p["title"],
            body=p["body"],
            state="closed" if p["merged"] else "open",
            merged=p["merged"],
            merged_at=T0 + timedelta(hours=p["hours"]) if p["merged"] else None,
            head_ref=p["head_ref"],
            author="dev",
            updated_at=T0 + timedelta(hours=p["hours"]),
        )
        for p in gold["pulls"]
    ]
    gh = OfflineGitHub(
        tarballs={commits[0].sha: sample_tarball()},
        commits=commits,
        files={shas[c["key"]]: c["files"] for c in gold["commits"]},
        pulls=pulls,
        branches=[(name, shas[key]) for name, key in gold["branches"]],
    )
    repo = Repository(project_id=project.id, owner=gold["repository"]["owner"], name=gold["repository"]["name"], default_branch="main")
    db.add(repo)
    db.commit()
    started = time.perf_counter()
    result = analyze(db, project.id, repo, gh, llm)
    seconds = time.perf_counter() - started

    names = {sha: f"commit:{key}" for key, sha in shas.items()}
    req_index = {r.id: n for n, r in enumerate(requirements)}

    def label(link: TraceLink) -> str:
        return names.get(link.target_key, f"{link.target_type}:{link.target_key}")

    links = db.scalars(select(TraceLink).where(TraceLink.repository_id == repo.id)).all()
    gold_set = {(n, target) for n, r in enumerate(gold["requirements"]) for target in r["gold"]}
    shown = [link for link in links if link.status in ("suggested", "accepted")]  # dismissed links stay hidden
    explicit = {(req_index[link.requirement_id], label(link)) for link in shown if link.origin == "explicit"}
    ai = {(req_index[link.requirement_id], label(link)) for link in shown if link.origin == "ai"}
    everything = explicit | ai
    residual_gold = gold_set - explicit  # what the AI suggestions still had to find
    statement = [r["statement"] for r in gold["requirements"]]
    db.close()
    return {
        "seconds": round(seconds, 2),
        "notices": result.notices,
        "all_links": prf(len(everything & gold_set), len(everything), len(gold_set)),
        "explicit_only": prf(len(explicit & gold_set), len(explicit), len(gold_set)),
        "ai_suggestions": prf(len(ai & residual_gold), len(ai), len(residual_gold)),
        "dismissed_by_llm": sum(1 for link in links if link.status == "dismissed"),
        "false_positives": sorted(f"{statement[n][:50]} -> {t}" for n, t in everything - gold_set),
        "missed": sorted(f"{statement[n][:50]} -> {t}" for n, t in gold_set - everything),
    }


# ---------- performance (NFR-01) ----------


def warm_models() -> dict:
    """Load the local models before timing, and report how long loading took."""
    out = {}
    for name, get in (("embedding_model", similarity.get_embedder), ("nli_model", nli.get_nli)):
        started = time.perf_counter()
        try:
            get()
            out[name] = round(time.perf_counter() - started, 2)
        except similarity.ModelUnavailable as exc:
            out[name] = f"unavailable: {exc}"
    return out


def perf_messages(llm, count: int = 200) -> dict:
    db = new_db()
    user = new_user(db)
    project = Project(name="perf", owner_id=user.id)
    db.add(project)
    db.flush()
    messages = synthetic.make_messages(count)
    t = {}
    started = time.perf_counter()
    add_messages(db, project, messages)
    db.commit()
    t["store_messages"] = time.perf_counter() - started
    step = time.perf_counter()
    created = runs = rule_batches = 0
    while True:
        result = extract_requirements(db, project, llm, llm_unavailable_reason=None if llm else NO_LLM_REASON)
        runs += 1
        created += result.requirements_created
        rule_batches += result.rule_based_batches
        if result.messages_remaining == 0 or result.messages_processed == 0:
            break
    t["extraction"] = time.perf_counter() - step
    step = time.perf_counter()
    with timed("eval perf validate") as timings:
        validation = validate_project(db, project, llm=llm)
        db.commit()
    t["validation"] = time.perf_counter() - step
    t["total"] = time.perf_counter() - started
    # Not timed: how many requirement pairs reached the similarity gate, and how many of them went through the NLI
    # model (both directions each): each requirement's top k (app/nlp/pair_checks.py candidate_pairs)
    open_statements = [
        r.current.statement
        for r in db.scalars(select(Requirement).where(Requirement.project_id == project.id)).all()
        if r.status not in pair_checks.CLOSED
    ]
    similar_pairs = nli_pairs = 0
    if len(open_statements) > 1 and not validation.similarity_unavailable_reason:
        vectors = _vectors(similarity.get_embedder(), open_statements)
        scores = vectors @ vectors.T
        similar_pairs = int(np.triu(scores >= pair_checks.CONFLICT_CANDIDATE, k=1).sum())
        nli_pairs = len(pair_checks.candidate_pairs(scores, range(len(open_statements)), settings.similarity_top_k))
    db.close()
    return {
        "messages": count,
        "requirements": created,
        "requirement_pairs": len(open_statements) * (len(open_statements) - 1) // 2,
        "similar_pairs": similar_pairs,
        "nli_pairs": nli_pairs,
        "extraction_runs": runs,
        "rule_based_batches": rule_batches,
        "seconds": {k: round(v, 2) for k, v in t.items()},
        "validation_steps": {k: round(v, 2) for k, v in timings.steps.items()},
        "per_message_ms": round(1000 * t["total"] / count, 1),
        "similarity_unavailable": validation.similarity_unavailable_reason,
    }


def perf_repo(llm) -> dict:
    files_1 = synthetic.make_repo_files()
    files_2 = synthetic.make_repo_files(changed=20)
    tar_1, tar_2 = synthetic.tarball(files_1), synthetic.tarball(files_2)
    started = time.perf_counter()
    parsed = parse_tarball(tar_1)
    parse_seconds = time.perf_counter() - started

    db = new_db()
    user = new_user(db)
    project = Project(name="perf repo", owner_id=user.id)
    db.add(project)
    db.flush()
    approved_requirements(db, project, user, synthetic.make_requirements())
    commits = [
        CommitInfo(synthetic.sha(f"c{n}"), f"Work on {synthetic.PACKAGES[n % 20]} (REQ-{n % 30 + 1:03d})", "dev", T0 + timedelta(hours=n))
        for n in range(50, 0, -1)
    ]
    files = {c.sha: [f"app/{synthetic.PACKAGES[n % 20]}/create.py"] for n, c in enumerate(commits)}
    pulls = [
        PullInfo(
            number=n,
            title=f"{synthetic.PACKAGES[n]} improvements",
            body="Updates the module.",
            state="open",
            merged=False,
            merged_at=None,
            head_ref=f"feature/{synthetic.PACKAGES[n]}",
            author="dev",
            updated_at=T0 + timedelta(hours=n),
        )
        for n in range(1, 11)
    ]
    gh = OfflineGitHub({commits[0].sha: tar_1}, commits, files, pulls, [("main", commits[0].sha)])
    repo = Repository(project_id=project.id, owner="acme", name="big", default_branch="main")
    db.add(repo)
    db.commit()
    step = time.perf_counter()
    first = analyze(db, project.id, repo, gh, llm)
    first_seconds = time.perf_counter() - step

    new = CommitInfo(synthetic.sha("c51"), "Change 20 modules", "dev", T0 + timedelta(hours=60))
    gh.commits.insert(0, new)
    gh.files[new.sha] = sorted(p for p in files_2 if files_2[p] != files_1.get(p))
    gh.tarballs[new.sha] = tar_2
    gh.branches = [("main", new.sha)]
    step = time.perf_counter()
    second = analyze(db, project.id, repo, gh, llm)
    second_seconds = time.perf_counter() - step
    db.close()
    return {
        "files": len(files_1),
        "python_files": parsed.python_files,
        "test_functions": parsed.test_functions,
        "requirements": 30,
        "changed_files_second_commit": len(gh.files[new.sha]),
        "seconds": {
            "parse_only": round(parse_seconds, 2),
            "first_analysis": round(first_seconds, 2),
            "second_analysis_with_drift": round(second_seconds, 2),
        },
        "first": {"explicit": first.explicit_added, "suggested": first.suggested_added, "dismissed": first.dismissed, "unchecked": first.unchecked},
        "second": {"drift_open": second.drift_open, "drift_high": second.drift_high},
    }


def run_perf(llm, label: str) -> dict:
    logger.warning("timing %s: 200 messages", label)
    messages = perf_messages(llm)
    logger.warning("timing %s: 500-file repository", label)
    repo = perf_repo(llm)
    out = {"messages_200": messages, "repo_500": repo}
    if isinstance(llm, RecordingLLM):
        out["llm"] = llm.summary()
    return out


# ---------- report ----------


def _f(value: Any, digits: int = 2) -> str:
    if value is None:
        return "–"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def _table(header: list[str], rows: list[list[Any]]) -> str:
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines += ["| " + " | ".join(_f(c) for c in row) + " |" for row in rows]
    return "\n".join(lines)


def _discussion(path: Path) -> str:
    if path.is_file():
        text = path.read_text(encoding="utf-8")
        if DISCUSSION_START in text and DISCUSSION_END in text:
            return text[text.index(DISCUSSION_START) : text.index(DISCUSSION_END) + len(DISCUSSION_END)]
    return f"{DISCUSSION_START}\n_Not written yet: add the discussion here after reading the numbers above._\n{DISCUSSION_END}"


def write_report(results: dict, path: Path) -> None:
    cfg, stats, modes = results["config"], results["dataset"], results["modes"]
    by_language = ", ".join(f"{LANGUAGE_NAMES[k]} {stats['messages_by_language'].get(k, 0)}" for k in LANGUAGES)
    providers = ", ".join(f"`{p}`" for p in cfg["llm_providers"]) or "none"
    out = [
        "# ReqGuard evaluation (Step 13)",
        "",
        f"Run {cfg['date']} on commit `{cfg['git_commit']}`. Generated by `backend/eval/run_eval.py`; only the "
        "Discussion section is written by hand. Raw numbers and error lists: `eval_results.json`.",
        "",
        "## Setup",
        "",
        f"- Dataset: {stats['messages']} messages in {stats['projects']} invented projects "
        f"({by_language}), "
        f"{stats['messages_without_requirements']} without any requirement; {stats['gold_requirements']} gold requirements "
        f"({stats['gold_non_functional']} non-functional), {stats['gold_vague_words']} vague words in "
        f"{stats['gold_with_vague_words']} requirements, {stats['duplicates']} duplicate, {stats['conflicts']} conflict "
        f"and {stats['change_requests']} change request pairs.",
        f"- LLM chain configured: `{cfg['llm_chain']}` → providers {providers}.",
        "- Modes: **llm** = the configured chain, exactly as the app uses it; **fallback** = no LLM (rule-based "
        "extraction, pair findings left unconfirmed, link suggestions not checked).",
        f"- Local models: `{cfg['embedding_model']}`, `{cfg['nli_model']}`.",
        f"- Extraction match: embedding cosine ≥ **{cfg['match_threshold']}** (fixed before the run, from BUILD_PLAN), "
        "one to one per project, best pair first.",
        f"- App thresholds, unchanged: duplicate ≥ {cfg['app_thresholds']['duplicate']}, NLI candidate ≥ "
        f"{cfg['app_thresholds']['conflict_candidate']}, contradiction ≥ {cfg['app_thresholds']['contradiction']}, "
        f"change request ≥ {cfg['app_thresholds']['change_request_similarity']}, trace similarity ≥ "
        f"{cfg['app_thresholds']['trace_similarity']}.",
        "",
    ]
    for mode, r in modes.items():
        if "llm" in r:
            llm = r["llm"]
            answered = ", ".join(f"`{m}` ({n})" for m, n in llm["answered_by"].items()) or "none"
            out.append(f"- **{mode}** LLM calls: {llm['calls']} ({llm['errors']} failed), answered by {answered}.")
            for msg in llm["error_messages"]:
                out.append(f"  - error: {msg}")
    out.append("")

    out += ["## 1. Requirement extraction", ""]
    rows = []
    for mode, r in modes.items():
        if "extraction" not in r:
            continue
        o = r["extraction"]["overall"]
        rows.append([mode, o["predicted"], o["gold"], o["tp"], o["precision"], o["recall"], o["f1"], o["type_accuracy"], o["sentence_precision"], o["sentence_recall"]])
    out += [
        _table(["mode", "extracted", "gold", "matched", "P", "R", "F1", "type acc.", "sentence P", "sentence R"], rows),
        "",
        "*Sentence P/R*: the item cites the gold item's source sentence (language-independent; not one to one).",
        "",
        "### Per language (language of the source message)",
        "",
    ]
    rows = []
    for mode, r in modes.items():
        if "extraction" not in r:
            continue
        for lang in LANGUAGES:
            o = r["extraction"]["by_language"][lang]
            rows.append([mode, LANGUAGE_NAMES[lang], o["predicted"], o["gold"], o["precision"], o["recall"], o["f1"], o["type_accuracy"], o["sentence_recall"]])
    out += [_table(["mode", "language", "extracted", "gold", "P", "R", "F1", "type acc.", "sentence R"], rows), ""]
    out += ["### Sensitivity to the match threshold (not used to choose it)", ""]
    rows = []
    for mode, r in modes.items():
        if "extraction" not in r:
            continue
        for t, o in r["extraction"]["sensitivity"].items():
            rows.append([mode, t, o["tp"], o["precision"], o["recall"], o["f1"]])
    out += [_table(["mode", "threshold", "matched", "P", "R", "F1"], rows), ""]

    out += ["## 2. Validation (on the gold requirements)", ""]
    rows = []
    for mode, r in modes.items():
        if "validation" not in r:
            continue
        v = r["validation"]
        for name, o in (("vague (requirement)", v["vague"]["overall"]["requirement_level"]), ("vague (word in client sentence)", v["vague"]["overall"]["word_level"])):
            rows.append([mode, name, o["gold"], o["predicted"], o["tp"], o["precision"], o["recall"], o["f1"]])
        for kind in (*PAIR_KINDS, "any_pair_issue"):
            o = v["pairs"]["overall"][kind]
            rows.append([mode, kind.replace("_", " "), o["gold"], o["predicted"], o["tp"], o["precision"], o["recall"], o["f1"]])
    out += [_table(["mode", "check", "gold", "flagged", "correct", "P", "R", "F1"], rows), ""]
    out += ["*any pair issue*: the pair was flagged with any of the three kinds, even if the kind is wrong.", ""]
    out += ["### Per language (vague: the requirement's message; pairs: the newer requirement's message)", ""]
    rows = []
    for mode, r in modes.items():
        if "validation" not in r:
            continue
        v = r["validation"]
        for lang in LANGUAGES:
            vw = v["vague"]["by_language"][lang]["requirement_level"]
            pa = v["pairs"]["by_language"][lang]["any_pair_issue"]
            rows.append([mode, LANGUAGE_NAMES[lang], vw["gold"], vw["precision"], vw["recall"], pa["gold"], pa["precision"], pa["recall"]])
    out += [_table(["mode", "language", "vague gold", "vague P", "vague R", "pair gold", "pair P", "pair R"], rows), ""]

    out += ["## 3. Traceability (tests/fixtures/repo: 4 code files, 3 test functions, 3 commits, 2 PRs, 6 requirements)", ""]
    rows = []
    for mode, r in modes.items():
        if "trace" not in r:
            continue
        t = r["trace"]
        for name in ("all_links", "explicit_only", "ai_suggestions"):
            o = t[name]
            rows.append([mode, name.replace("_", " "), o["gold"], o["predicted"], o["tp"], o["precision"], o["recall"]])
    out += [
        _table(["mode", "links", "gold", "shown", "correct", "P", "R"], rows),
        "",
        "*ai suggestions*: recall is over the gold links that explicit IDs did not already find. Dismissed links are "
        "hidden in the app, so they count as not suggested. With 10 gold links these numbers are only indicative.",
        "",
    ]

    if results.get("performance"):
        out += ["## 4. Performance (NFR-01)", ""]
        perf = results["performance"]
        load = cfg.get("model_load_seconds") or perf.get("model_load_seconds") or {}
        if all(v == 0.0 for v in load.values()):
            load_text = "not measured in this run (the models were already loaded by the accuracy evaluation)"
        else:
            load_text = ", ".join(f"{k} {v} s" for k, v in load.items())
        out.append(f"Machine: {cfg['machine']}. Local model load, once per process, not in the timings: {load_text}.")
        out.append("")
        rows = []
        for label, p in perf.items():
            if not isinstance(p, dict) or "messages_200" not in p:
                continue
            m, rp = p["messages_200"], p["repo_500"]
            rows.append([label, "200 messages", m["seconds"]["total"], f"extraction {m['seconds']['extraction']} s, validation {m['seconds']['validation']} s; {m['requirements']} requirements, {m['per_message_ms']} ms/message"])
            rows.append([label, "500-file repo, first analysis", rp["seconds"]["first_analysis"], f"parse alone {rp['seconds']['parse_only']} s; {rp['python_files']} Python files, {rp['test_functions']} tests, {rp['requirements']} requirements"])
            rows.append([label, "500-file repo, next commit (20 files changed) + drift", rp["seconds"]["second_analysis_with_drift"], f"{rp['second']['drift_open']} open drift findings"])
        out += [_table(["mode", "task", "seconds", "detail"], rows), ""]
        for label, p in perf.items():
            if isinstance(p, dict) and "messages_200" in p and p["messages_200"]["validation_steps"]:
                steps = ", ".join(f"{k} {v} s" for k, v in p["messages_200"]["validation_steps"].items())
                out.append(f"- {label}: validation steps of the 200 messages: {steps}.")
                if "nli_pairs" in p["messages_200"]:
                    m = p["messages_200"]
                    if "similar_pairs" in m:
                        out.append(
                            f"  - {m['similar_pairs']} of {m['requirement_pairs']} requirement pairs reached the "
                            f"similarity gate; {m['nli_pairs']} of them (each requirement's top "
                            f"{cfg['app_thresholds'].get('similarity_top_k', '?')}) went through NLI (both directions)."
                        )
                    else:
                        out.append(f"  - {m['nli_pairs']} of {m['requirement_pairs']} requirement pairs went through NLI (both directions).")
            if isinstance(p, dict) and "llm" in p:
                answered = ", ".join(f"`{k}` ({v})" for k, v in p["llm"]["answered_by"].items())
                out.append(f"- {label}: {p['llm']['calls']} LLM calls ({p['llm']['errors']} failed), answered by {answered}.")
        out.append("")

    out += ["## 5. Error examples (mode llm when it ran, else fallback)", ""]
    pick = modes.get("llm") or modes.get("fallback") or {}
    if "extraction" in pick:
        e = pick["extraction"]
        out.append("Missed gold requirements (best cosine with any extracted item):")
        out += [f"- [{x['language']}] {x['text']} — best {x['best_cosine']}: {x['best_extracted']}" for x in e["misses"][:12]]
        out.append("")
        out.append("Extracted but not matched:")
        out += [f"- [{x['language']}] {x['statement']} — best {x['best_cosine']}" for x in e["false_positives"][:12]]
        out.append("")
        if e["type_errors"]:
            out.append("Type errors:")
            out += [f"- {x['text']} — gold {x['gold_type']}, extracted {x['extracted_type']}" for x in e["type_errors"]]
            out.append("")
    if "validation" in pick:
        v = pick["validation"]
        out.append("Pair check errors:")
        out += [f"- {x['error']}: predicted {x['predicted']}, gold {x['gold']}: {' / '.join(x['pair'])}" for x in v["pair_errors"][:15]]
        out.append("")
        out.append("Vague wording errors:")
        out += [
            f"- [{x['language']}] {x['source']} — gold {x['gold_words']}, found {x['found_in_source']}, flagged {x['flagged']}"
            for x in v["vague_errors"][:15]
        ]
        out.append("")
    if "trace" in pick:
        t = pick["trace"]
        out.append("Trace links shown but not gold: " + ("; ".join(t["false_positives"]) or "none"))
        out.append("")
        out.append("Gold trace links not shown: " + ("; ".join(t["missed"]) or "none"))
        out.append("")

    out += ["## Discussion", "", _discussion(path), ""]
    path.write_text("\n".join(out), encoding="utf-8")


# ---------- the run ----------


def _git_commit() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=BACKEND_DIR, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def _machine() -> str:
    import os
    import platform

    return f"{platform.system()} {platform.release()}, {platform.processor() or platform.machine()}, {os.cpu_count()} CPUs, Python {platform.python_version()}"


def run(
    data: dict,
    *,
    llm=None,
    modes: tuple[str, ...] = ("llm", "fallback"),
    trace_gold: dict | None = None,
    perf: bool = True,
    perf_llm: bool = False,
    out_dir: Path = RESULTS,
) -> dict:
    """Evaluate `data` in each mode and write eval_results.json and eval_report.md to `out_dir`.

    `llm`: the client for mode "llm"; None reads LLM_CHAIN from backend/.env. `trace_gold`: None skips traceability.
    """
    check_dataset(data)
    providers: list[str] = []
    notes: list[str] = []
    if "llm" in modes and llm is None:
        try:
            llm = get_llm()
        except LLMNotConfiguredError as exc:
            notes.append(f"Mode llm skipped: {exc}")
            modes = tuple(m for m in modes if m != "llm")
    if llm is not None:
        providers = [f"{p.name}:{p.model}" for p in getattr(llm, "providers", [])] or [str(getattr(llm, "model", "?"))]

    results: dict = {
        "config": {
            "date": datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"),
            "git_commit": _git_commit(),
            "machine": _machine(),
            "llm_chain": settings.llm_chain,
            "llm_providers": providers,
            "embedding_model": settings.embedding_model,
            "nli_model": settings.nli_model,
            "match_threshold": MATCH_THRESHOLD,
            "app_thresholds": {
                "duplicate": pair_checks.DUPLICATE,
                "conflict_candidate": pair_checks.CONFLICT_CANDIDATE,
                "contradiction": pair_checks.CONTRADICTION,
                "change_request_similarity": settings.change_request_similarity,
                "similarity_top_k": settings.similarity_top_k,
                "trace_similarity": settings.trace_similarity,
            },
            "notes": notes,
        },
        "dataset": dataset_stats(data),
        "modes": {},
    }
    # Loaded once per process, before anything is timed, so no timing below includes it
    results["config"]["model_load_seconds"] = warm_models()
    for mode in modes:
        client = RecordingLLM(llm) if mode == "llm" else None
        logger.warning("mode %s: extraction", mode)
        entry: dict = {"extraction": run_extraction(data, client)}
        logger.warning("mode %s: validation", mode)
        entry["validation"] = run_validation(data, client)
        if trace_gold is not None:
            logger.warning("mode %s: traceability", mode)
            entry["trace"] = run_trace(trace_gold, client)
        if client is not None:
            entry["llm"] = client.summary()
        results["modes"][mode] = entry

    if perf:
        results["performance"] = {"fallback": run_perf(None, "fallback")}
        if perf_llm and llm is not None:
            results["performance"]["llm"] = run_perf(RecordingLLM(llm), "llm")

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "eval_results.json").write_text(json.dumps(results, indent=1, ensure_ascii=False, default=str), encoding="utf-8")
    write_report(results, out_dir / "eval_report.md")
    return results


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="ReqGuard evaluation (Step 13)")
    parser.add_argument("--mode", choices=("llm", "fallback", "both"), default="both")
    parser.add_argument("--skip-perf", action="store_true", help="skip the NFR-01 timings")
    parser.add_argument("--perf-llm", action="store_true", help="also time the pipeline with the real LLM")
    parser.add_argument("--no-trace", action="store_true", help="skip the traceability evaluation")
    parser.add_argument("--projects", help="comma-separated project ids, e.g. p01,p02 (quick runs)")
    parser.add_argument("--out", type=Path, default=RESULTS)
    parser.add_argument("--report-only", action="store_true", help="rebuild eval_report.md from eval_results.json")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO if args.verbose else logging.WARNING, format="%(levelname)s %(name)s: %(message)s")

    if args.report_only:
        write_report(load_json(args.out / "eval_results.json"), args.out / "eval_report.md")
        print(f"Written: {args.out / 'eval_report.md'}")
        return

    data = load_json(DATA)
    if args.projects:
        wanted = set(args.projects.split(","))
        data["projects"] = [p for p in data["projects"] if p["id"] in wanted]
    modes = ("llm", "fallback") if args.mode == "both" else (args.mode,)
    results = run(
        data,
        modes=modes,
        trace_gold=None if args.no_trace else load_json(TRACE_GOLD),
        perf=not args.skip_perf,
        perf_llm=args.perf_llm,
        out_dir=args.out,
    )
    for mode, r in results["modes"].items():
        e, v = r["extraction"]["overall"], r["validation"]
        print(
            f"{mode}: extraction P={_f(e['precision'])} R={_f(e['recall'])} F1={_f(e['f1'])} type={_f(e['type_accuracy'])}; "
            f"vague R={_f(v['vague']['overall']['requirement_level']['recall'])}; "
            + "; ".join(f"{k} P={_f(v['pairs']['overall'][k]['precision'])} R={_f(v['pairs']['overall'][k]['recall'])}" for k in PAIR_KINDS)
        )
    print(f"Written: {args.out / 'eval_results.json'} and {args.out / 'eval_report.md'}")


if __name__ == "__main__":
    main()
