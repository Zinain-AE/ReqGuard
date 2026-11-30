# Step 12: Release readiness report, PDF/CSV, PR comment

SRS: FR-17 (report + PDF), FR-18 (PR comment). Branch `step-12-report` (clean, on top of Step 11).

## Context
Part B ends with a release readiness report. Step 10 gives coverage per requirement (`app/trace/coverage.py`, `build_matrix`), Step 11 gives analysis runs with impact and findings (`app/rules/detect.py current_run`, `AnalysisRun.impact/findings`). Step 12 turns these into a stored report snapshot with a rule-based, cautiously worded verdict, exports it (PDF/CSV), and posts a summary on a GitHub PR, also from CI.

**Decisions (your answers):**
- CI signs in with a **per-project CI key** (shown once, stored hashed, only allowed to run the PR report).
- PR comment **analyses the PR's base..head** (downloads/parses both commits without moving the repo head), runs detection for that range, then reports.
- **LLM plain-language summary included** (prompt `report_summary`); **no impact graph**.
- **Acknowledged High findings → Needs attention** (only open High → Not ready).
- PDF stays on reportlab (already used in Step 8B), not WeasyPrint.
- Commits: no AI attribution lines (CLAUDE.md rule 11).

## Verdict rules (`app/reports/verdict.py`, pure, documented in a `VERDICT_RULES` table)
| id | Level | Fires when |
|---|---|---|
| NR-1 | Not ready | any **open** High analysis finding in the run |
| NR-2 | Not ready | an approved requirement has an open High validation finding (`Requirement.open_high`) |
| NA-1 | Needs attention | any **acknowledged** High finding |
| NA-2 | Needs attention | any open Medium finding |
| NA-3 | Needs attention | an approved requirement has no tests (coverage `not_started` / `code_only`) |
| NA-4 | Needs attention | unanswered clarification questions (no answers, status ≠ rejected) |
| NA-5 | Needs attention | no analysis run for the range (no repo / never analysed) |
| NA-6 | Needs attention | manual report whose head ≠ analysed repo head (stale range) |
| NA-7 | Needs attention | no approved requirements |
Otherwise **Ready to review**. Low findings and dismissed findings do not change the verdict. Every verdict carries the fixed line: *"This verdict comes from fixed rules over stored data. It is not proof that the release is safe."* `evaluate(facts) -> (verdict, [reason{rule, level, text}])`.

## Data (migration `d4e5f6a7b8c9_release_reports.py`, down_revision `c3d4e5f6a7b8`)
Follow the `c3d4e5f6a7b8` pattern (`JSON` with JSONB variant, `_fk`, `_timestamps`, `TABLES` + RLS loop guarded by `dialect.name == "postgresql"`). Models in `app/models/report.py`, exported from `app/models/__init__.py`.
- `release_reports`: id, project_id (cascade), repository_id (set null), run_id (set null), base_sha, head_sha, pr_number (nullable), trigger (`manual` | `pr` | `ci`), verdict, reasons (JSON), content (JSON snapshot, validated by `ReportContent`), summary_text + summary_origin (`ai`) + summary_status (`suggested`), created_by_id (nullable), created_at.
- `report_pr_comments`: id, project_id, repository_id (cascade), pr_number, github_comment_id (BigInteger), html_url, report_id (set null), created_at/updated_at; unique (repository_id, pr_number).
- `ci_keys`: id, project_id (unique, cascade), key_hash (sha256, unique), hint (last 4 chars), created_by_id, created_at, last_used_at.
- `RunOut.trigger` Literal gains `"pr"` (the column is 10 characters); `current_run()` (and so `drift_badges`) skips `pr` runs so the Analysis/Traceability pages keep showing the default branch.

## Report builder (FR-17) — `app/reports/readiness.py`
- `report_content(db, project, repo, run) -> ReportContent` (Pydantic in `app/schemas/reports.py`):
  - **summary**: requirements by status (`REQUIREMENT_STATUSES`), approved count (`approval is not None`), coverage counts for approved requirements (`approved_requirements()` from `app/code/analyze.py` + `build_matrix()` from `app/trace/matrix.py`), findings by severity × status (open / acknowledged; dismissed counted separately), unanswered clarifications (derived as in `app/ai/clarify.py question_state`), tasks by `TASK_STATUSES`.
  - **details**: approved requirements without tests (code, statement, coverage, reason); non-dismissed findings (severity, status, category, title, message, requirement code, evidence files/functions/tests, `recommended_check`); coverage table rows (code, statement, level, tests); change impact summary (`run.impact.counts`, affected requirements, dependency files); range (base/head sha + titles, repo url, PR number); notices (e.g. "Coverage uses links from the latest analysis of <default branch>").
- `generate_report(db, project, repo, run, *, trigger, user_id, pr_number=None, llm=None) -> ReleaseReport`: content → verdict → optional LLM summary → store row, flush.
- Range: no range → `current_run`; with base/head → `find_run` else the same comparison as `POST /analysis/run`. Extract that body of `run_analysis` (`app/api/analysis.py`) into `compare_commits(db, project, repo, base_sha, head_sha, user_id, trigger)` and reuse it from both routers.

**LLM summary** — `app/ai/prompts/report_summary.md` + `app/ai/report_summary.py`: `LLMClient.complete_json("report_summary", {verdict, reasons, counts, top findings}, ReportSummary)`; schema `{summary: str, enough_information: bool}`; only stored findings in the prompt, "not enough information" instruction, retry-once via the existing client. No LLM or `LLMError` → report is stored without a summary plus a notice (never blocks the report).

## Exports — `app/reports/readiness_export.py`
- `build_pdf(report, project_name) -> bytes`: reuse `stamp`, `export_filename(kind="release-report")`, `_latin`, styles and table style from `app/reports/test_case_export.py`. Layout: title, project, repository, commit range (short shas + titles, PR #), generated at; verdict box + reasons + disclaimer; AI summary (labelled "AI suggestion"); summary table; findings table (severity, status, title, requirement, recommended check); approved-without-tests list; coverage table; change impact counts.
- `build_csv(report, project_name) -> str`: same BOM/Project/Exported header as other CSVs, then blank-row-separated sections (Summary, Findings, Coverage) each with its own header; `csv_cell` for formula safety.

## PR comment (FR-18)
- `app/code/github.py` additions: `get_pull(number) -> PullRef{number, title, base_sha, head_sha, html_url, state}`; `find_comment(number, marker)` (paged issue comments); `create_comment(number, body)`; `update_comment(comment_id, body)` (returns None on 404 = comment deleted). A `_write()` helper maps 403/404 on write to `GitHubPermissionError(ConnectorError)`: *"The GitHub token cannot write comments on owner/name. Give GITHUB_TOKEN 'Pull requests: Read and write' (fine-grained) or the 'repo' scope (classic)."*
- `app/code/analyze.py`: rename `_store_snapshot` → `store_snapshot` (keep callers) and add `analyze_range(db, project_id, repo, gh, base_sha, head_sha) -> AnalysisRun` (store both snapshots, `detect_changes(..., base_sha=..., trigger="pr")`, does not touch `repo.head_sha`).
- `app/reports/pr_comment.py`: `build_comment(report, link) -> str` with hidden marker `<!-- reqguard-report project:{id} -->`, verdict heading, range, counts table, top 5 findings, disclaimer, link `{settings.frontend_url}/reports?report={id}`.
- `app/reports/pull_request.py`: `report_pull_request(db, project, repo, number, *, trigger, user_id, llm)`: get_pull → analyze_range → generate_report → stored comment id → `update_comment`; else `find_comment` by marker → update; else create; upsert `report_pr_comments`; commit. Returns `{report, comment_url, updated}`.
- Errors: no `GITHUB_TOKEN` → 409 "Set GITHUB_TOKEN…"; `GitHubPermissionError` → 403 with that message; other `ConnectorError` → 502 (`_bad_gateway`).

## API
`app/api/reports.py` (prefix `/projects/{project_id}/reports`, `OwnedProject`), registered in `app/main.py`:
| Method | Path | |
|---|---|---|
| GET | `` | past reports (id, created_at, verdict, range, pr_number, trigger, key counts) |
| POST | `` | `{base_sha?, head_sha?}` → generate + store → `ReportOut` |
| GET | `/{id}` | stored snapshot |
| GET | `/{id}/export.pdf`, `/{id}/export.csv` | files (`Response` + Content-Disposition, like test-case export) |
| POST | `/pull-request` | `{pr_number}` → analyse PR range, report, post/update comment |
| GET/POST/DELETE | `/ci-key` | status (hint, dates) / create-or-rotate (returns key once) / revoke |

`app/api/ci.py`: `POST /ci/pull-request`, header `X-ReqGuard-Key`, body `{pr_number, repository?}`; key looked up by sha256; 401 on missing/unknown key; 422 if `repository` ≠ connected repo; updates `last_used_at`; returns `{report_id, verdict, comment_url}`.

## Frontend (Trace stage colours come from `lib/stages.ts`, `/reports` is already in `STAGE_ROUTES.trace` and the TopBar)
- `lib/api.ts`: types `ReleaseReport`, `ReportListItem`, `ReportVerdict`, `VERDICT_LABELS`; `listReports`, `generateReport`, `getReport`, `reportToPullRequest`, `reportExportUrl(projectId, id, "pdf"|"csv")`, `getCiKey`, `createCiKey`, `deleteCiKey`.
- `app/(dashboard)/reports/page.tsx`: replace the placeholder; same pattern as the Analysis page (`useSelectedProject`, `PageHeader crumbs={["Project","Trace","Reports"]}`, `Suspense`, `NoProjectSelected`).
- `components/reports/ReportsView.tsx`: range selector (reuses `getAnalysis` snapshots + `commitLabel`, exported from `AnalysisView.tsx`), Generate report; `?report=id` opens a past report (PR-comment link).
- `VerdictBanner.tsx` (verdict, reasons, disclaimer, AI summary marked as suggestion), summary tiles (same `TILE` style as Analysis), sections (approved without tests, findings read-only using `SEVERITY_TONE/LABELS`, coverage table using `COVERAGE_LABELS/COVERAGE_TONE`, change impact), Export PDF/CSV links (`secondaryButton`), `PullRequestPanel.tsx` (PR number input, Post to PR, comment link, clear 403 message), `CiKeyPanel.tsx` (create/rotate/revoke, key shown once), `PastReports.tsx` list.
- Use theme tokens only (`bg-panel`, `border-line`, `text-stage`…), no raw `white/zinc/violet`.

## Docs
- `docs/reports.md` (style of `docs/analysis.md`): flow, verdict rules table, report contents, exports, PR comment, CI key, API, data/RLS, tests, limits (fork PRs, long requests on Render, Latin-only PDF font).
- `docs/plans/step-12-plan.md` (this plan, with decisions).
- `docs/examples/reqguard-pr.yml`: GitHub Actions example (docs only) on `pull_request: [opened, synchronize, reopened]`, `curl -fsS` to `$REQGUARD_API_URL/ci/pull-request` with `secrets.REQGUARD_KEY`; the comment itself is written by the backend's `GITHUB_TOKEN`.
- `backend/.env.example`: GITHUB_TOKEN comment now says PR comments need "Pull requests: Read and write". `requirements.txt`: add `pypdf` (tests read PDF text).

## Tests (backend, GitHub faked with respx via `tests/trace_helpers.py FakeGitHub`, extended with `pulls/{n}`, issue-comments GET/POST and comment PATCH routes)
- `test_report_verdict.py`: every rule; acknowledged High → Needs attention; dismissed/Low ignored; disclaimer always present.
- `test_reports_api.py`: content counts (statuses, approved, coverage, findings by severity, unanswered clarifications, tasks); snapshot stored and listed; old report unchanged after data changes; range reuse/compare; 404 for other users; CSV sections; PDF non-empty with key text via pypdf (project name, verdict, "not proof").
- `test_pr_comment.py`: first post creates; re-run PATCHes the same comment (one POST total); deleted comment → recreated; marker found without stored row → updated; 403 on POST → API 403 with the permission message; no token → 409; CI key: missing/wrong → 401, correct → works, repo mismatch → 422, only hash stored.
- `test_report_summary.py`: FakeLLM summary stored with origin `ai`; invalid JSON twice / no LLM → report still stored with a notice.
- `test_rls.py`: `test_step_12_tables_are_checked`; `test_postgresql.py`: add the 3 tables to the RLS check and new JSON columns to `JSON_COLUMNS`.
- Frontend: small `lib` test for verdict labels/export URL if it fits the existing `npm test` pattern.

## Verification
1. `cd backend && pytest -q` (full suite).
2. `cd frontend && npm run lint && npm run build && npm test`.
3. Manual: `alembic upgrade head` on local SQLite; run backend + frontend; select a project with an analysed repo → Reports → Generate (default and a chosen range) → check verdict, tiles, sections → Export PDF/CSV → Post to PR on the demo repo (re-post edits the same comment) → create CI key and call `/ci/pull-request` with curl.
4. Supabase is **not** upgraded without asking (memory: ask before each upgrade); the PostgreSQL tests run after that with `TEST_DATABASE_URL`.
5. Small commits (migration+models, builder+verdict, exports, PR comment+CI, frontend, docs), then a short summary and how to test.

## As built
- User guide: [../reports.md](../reports.md). Workflow example: [../examples/reqguard-pr.yml](../examples/reqguard-pr.yml).
- PR-range analysis runs use trigger `pr` (not `pull_request`, which does not fit `analysis_runs.trigger`).
- `report_pr_comments`/`ci_keys` as planned; the report link is `FRONTEND_URL/reports?project=…&report=…`.
