# ReqGuard evaluation (Step 13)

This folder measures how well ReqGuard's pipeline works on a labelled set of client messages, and how long it
takes. It does not change any app behaviour or threshold.

```
cd backend
.venv/Scripts/python -m eval.run_eval                       # modes llm + fallback, timings without the LLM
.venv/Scripts/python -m eval.run_eval --perf-llm            # also time the pipeline with the real LLM
.venv/Scripts/python -m eval.run_eval --mode fallback --skip-perf   # offline: no LLM calls at all
.venv/Scripts/python -m eval.run_eval --projects p01,p02 --out /tmp/eval   # quick run on two projects
```

Results go to `results/eval_results.json` (every number and error list) and `results/eval_report.md` (tables).
The report's Discussion section lies between `<!-- discussion:start -->` and `<!-- discussion:end -->`. It is
written by hand and kept when the report is generated again.

Every run uses its own in-memory SQLite database. The `DATABASE_URL` in `.env` is never used. Mode `llm` calls the
providers in `LLM_CHAIN` (backend/.env) exactly as the app does, so it uses free quota: about 40 calls for the
accuracy run, and more with `--perf-llm`. The first run also downloads the two local models if they are not cached
yet.

## Files

| File | What it is |
|---|---|
| `data/conversations.json` | 12 invented projects and 60 messages (26 English, 20 Banglish, 14 Bangla), with gold labels |
| `data/trace_gold.json` | 6 requirements and their gold links in the sample repo `tests/fixtures/repo` |
| `run_eval.py` | The evaluation, as a CLI and as `run()` (used by `tests/test_eval.py`) |
| `synthetic.py` | Seeded generators for the timings: 200 messages and a 500-file Python repository |
| `page_timings.mjs` | Page load timings in a browser (Playwright, installed outside the repo; usage in the file) |
| `results/` | The last run's results; `page_timings.json` holds page loads before and after the `perf-loading` work |

## Labels (`data/conversations.json`)

Each message has `id, source, channel, author, sent_at, language (en | banglish | bn), text` and `gold`. The
language is the message's main language; several messages mix English words into Bangla or Banglish. Names,
companies and numbers are made up.

Each gold requirement has:
- `text`: the requirement in English, as a reviewer would write it ("... shall ...").
- `type`: `functional` or `non_functional`, plus `nfr_category` for non-functional requirements.
- `source_sentence`: the exact part of the message the requirement comes from. Two requirements may share one.
- `vague_words`: words in the client's sentence that people could read differently (as in ISO/IEC/IEEE 29148).
  They were labelled by judgement, not copied from `app/nlp/lexicon.py`. A few are not in the lexicon on purpose
  ("secure", "reliable", "attractive", "স্মুথভাবে", "jhamela chara"), and some lexicon words appear in a sense that
  is not vague ("সবচেয়ে বেশি বিক্রি" = best-selling).
- `accepted`: the team lead had accepted it before the later messages arrived. This is what makes a later change a
  change request.

Pair labels per project, given as `[older, newer]` and using the app's definitions:
- `duplicates`: the two say the same thing.
- `conflicts`: they cannot both hold, and the older one is not accepted.
- `change_requests`: a later requirement changes an earlier, accepted one.

Messages with no requirement (greetings, a question about the timeline) test precision. `run_eval.check_dataset`
rejects a source sentence that is not in its message, a vague word that is not in its sentence, and an unknown id.

## What is measured

- **Extraction.** The messages go through `extract_requirements`. Each extracted statement is matched one to one,
  within its project, with the gold statement of highest embedding cosine (all-MiniLM-L6-v2). A pair counts as a
  match from **0.8**, the threshold BUILD_PLAN set before any run. The report also gives a 0.6–0.9 table to show
  how much the numbers depend on that threshold; the table is not used to choose a threshold. Type accuracy is
  computed on the matched pairs. "Sentence P/R" asks whether an item cites the gold item's source sentence, which
  does not depend on language. The rule-based fallback keeps the client's Bangla or Banglish sentence as its
  statement, and the English embedding model cannot match that to English gold text.
- **Validation.** This is run on the gold requirements, not the extracted ones, so that extraction errors do not
  count twice. `validate_project` runs the word rules and the pair checks (embeddings, NLI, then the LLM's
  confirmation). Vague wording is scored per requirement (flagged or not) and per word in the client's sentence.
  Duplicates, conflicts and change requests are scored as unordered pairs per kind, plus an "any pair issue" row
  that ignores the kind.
- **Traceability.** The 6 requirements are approved, and `analyze()` runs on the sample repository through an
  in-memory GitHub stand-in (3 commits, 2 PRs, 3 branches). The script scores the links the app would show:
  explicit and AI-suggested, without dismissed ones. Recall for AI suggestions only counts gold links that explicit
  requirement IDs had not already found.
- **Per language.** Every score is split by the language of the source message.
- **Modes.** `llm` uses the configured chain, and the report names the models that actually answered. `fallback`
  uses no LLM, which is what the app does when no provider answers.
- **NFR-01 timings.** The first task is 200 synthetic messages through extraction and validation. The second is a
  synthetic 500-file repository (400 code files, 100 test files, 30 approved requirements): parsing it, the first
  `analyze()`, then a commit that changes 20 files and a second `analyze()` with drift detection. The local models
  are loaded before timing, and the load time is reported on its own line.

## Limits to keep in mind

- The set is small (78 gold requirements, 17 labelled pairs, 10 gold trace links), so one item moves a score by
  several points, and there are no confidence intervals.
- The same team wrote the lexicon, the prompts and these labels, so the scores are probably higher than on real
  client data.
- LLM answers vary from run to run even at temperature 0, and the free providers may fall through to another
  model. The report names the model that answered each call.
