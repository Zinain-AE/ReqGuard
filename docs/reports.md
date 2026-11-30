# Reports: release readiness, PDF/CSV and the pull request comment (Step 12)

How ReqGuard turns the approved requirements, trace links (Step 10) and change detection findings (Step 11) into a
release readiness report. Plan: [plans/step-12-plan.md](plans/step-12-plan.md). SRS: FR-17, FR-18.

The verdict is plain code over stored data (CLAUDE.md rule 4). Only the short summary is written by an LLM, and it
is marked as an AI suggestion (rule 2). Wording stays cautious, and every verdict says it is not proof that a release
is safe (rule 7).

## Flow

1. **Generate report** on the Reports page (Trace stage):
   - with no range, it uses the current change detection run (the one the Analysis page shows);
   - with a base and/or head, it compares those analysed commits again first (same as "Run detection").
2. The builder (`app/reports/readiness.py`) collects the summary, the details and the verdict. It stores everything
   as a snapshot in `release_reports.content`, so an earlier report reads the same later.
3. If an LLM is configured, `app/ai/report_summary.py` asks for a 2–4 sentence summary using only the stored facts
   (prompt `report_summary`). On failure or "not enough information", the report is stored without one, with a note.
4. **Export PDF / CSV** downloads the stored report.
5. **Post to PR** (or the GitHub Actions call) reads the pull request, analyses its base and head commits, stores a
   report and posts or edits one comment on the pull request.

## Report contents (FR-17)

- **Summary:** requirements by status, approved count, coverage levels of the approved requirements, clarification
  questions without an answer, tasks by status, and two kinds of findings, always shown apart (page tiles, PDF, CSV,
  PR comment) so a verdict reason matches the numbers:
  - **code findings**: change detection findings by severity (open and acknowledged; dismissed counted apart). They
    drive NR-1, NA-1 and NA-2;
  - **requirement findings**: open validation findings (vague, missing information, conflict…) on approved
    requirements by severity, with the codes that have a high one. They drive NR-2. Reports made before this was
    added show "—" / "not counted".
- **Details:**
  - approved requirements without tests (coverage "Not started" or "Code only");
  - open and acknowledged findings with their evidence (files, functions, tests) and recommended check;
  - the coverage table;
  - the change impact summary;
  - notes (for example, that a PR report's coverage uses the default branch's links).

## Verdict rules (`app/reports/verdict.py`)

The worst rule that fires sets the verdict; every rule that fires is listed as a reason.

| Rule | Verdict | Fires when |
|---|---|---|
| NR-1 | Not ready | an open high-severity code finding (change detection) in the compared range |
| NR-2 | Not ready | an approved requirement has an open high-severity requirement (validation) finding |
| NA-1 | Needs attention | a high-severity code finding is acknowledged but not dismissed |
| NA-2 | Needs attention | an open medium-severity code finding |
| NA-3 | Needs attention | an approved requirement has no linked tests |
| NA-4 | Needs attention | clarification questions without an answer |
| NA-5 | Needs attention | no change detection run (no repository, or not analysed) |
| NA-6 | Needs attention | the report's head is not the repository's analysed head (Reports page only) |
| NA-7 | Needs attention | no requirement is approved |

When no rule fires the verdict is **Ready to review**. Low-severity and dismissed findings do not change it. Every
verdict carries: "This verdict comes from fixed rules over stored data. It is not proof that the release is safe."

## Exports

- **PDF** (`app/reports/readiness_export.py`, reportlab as in Step 8B): project, repository, commit range and PR,
  verdict with reasons and the disclaimer, the AI summary (labelled), summary table, findings, approved requirements
  without tests, coverage table, change impact, notes.
- **CSV:** a header block (project, range, verdict, reasons), then the Summary, Findings and Coverage tables,
  separated by blank rows. UTF-8 with a byte order mark; cells are protected against formula injection.

## Pull request comment (FR-18)

- `GitHubClient.get_pull` gives the base and head commits.
- `analyze_range` (`app/code/analyze.py`) downloads and parses each commit that has no snapshot yet (one tarball
  each), then runs change detection with trigger `pr`.
  - The repository's analysed head, commits and trace links are not changed.
  - The Analysis page leaves `pr` runs out of its current run.
  - The PR commits do appear in its commit lists.
- The comment (`app/reports/pr_comment.py`) contains:
  - the verdict and its reasons;
  - a counts table and the top 5 findings;
  - a link to `FRONTEND_URL/reports?project=…&report=…`;
  - the disclaimer;
  - a hidden marker `<!-- reqguard-report project:N -->`.
- **Re-runs edit the same comment.** ReqGuard tries, in order:
  1. the comment id stored in `report_pr_comments`;
  2. a comment found by the marker;
  3. a new comment (also used when someone deleted the earlier one).
- **Errors:**
  - no `GITHUB_TOKEN`: 409;
  - a token that may not write comments: **403**, "The GitHub token cannot write comments on owner/name. Give
    GITHUB_TOKEN 'Pull requests: Read and write' …". Nothing is stored;
  - other GitHub errors: 502.

## GitHub Actions and the CI key

- The Reports page makes one key per project ("Make a key").
  - It is shown once; only its SHA-256 hash and last 4 characters are stored (`ci_keys`).
  - Making a new key stops the old one, and "Delete key" stops it.
- The key can only call `POST /ci/pull-request` (header `X-ReqGuard-Key`, body `{pr_number, repository}`).
  - A missing or unknown key gives 401.
  - A `repository` other than the connected one gives 422.
- Example workflow (documentation only): [examples/reqguard-pr.yml](examples/reqguard-pr.yml). It runs on
  `pull_request` and calls the endpoint with `curl`; the comment is written by the backend's token.

## API

Owner only, under `/projects/{id}/reports`, except the CI call.

| Method | Path | |
|---|---|---|
| GET | `/reports` | past reports, newest first |
| POST | `/reports` | `{base_sha?, head_sha?}` → generate and store |
| GET | `/reports/{report_id}` | one stored report |
| GET | `/reports/{report_id}/export.pdf`, `/export.csv` | files |
| POST | `/reports/pull-request` | `{pr_number}` → PR report + comment |
| GET / POST / DELETE | `/reports/ci-key` | status / make (returns the key once) / delete |
| POST | `/ci/pull-request` | CI key in `X-ReqGuard-Key` |

## Data

Migration `d4e5f6a7b8c9`:
- new tables `release_reports`, `report_pr_comments` and `ci_keys`, each with row level security on PostgreSQL;
- `analysis_runs.trigger` also allows `pr`.

## Tests

| File | What it checks |
|---|---|
| `tests/test_report_verdict.py` | every verdict rule, acknowledged High, rule order, cautious wording |
| `tests/test_reports_api.py` | content and counts, stored snapshots, ranges, clarifications, owner only, AI summary, CSV sections, PDF text (pypdf) |
| `tests/test_pr_comment.py` | first post creates, re-run edits, deleted comment re-posted, marker found, read-only token (403), missing token, CI key lifecycle; GitHub faked with respx |
| `tests/test_rls.py`, `tests/test_postgresql.py` | RLS on the new tables |
| `frontend/components/reports/ReportView.test.tsx` | verdict first, AI summary label, tiles, sections, export links, past reports |

## Limits

- **Pull request reports:**
  - coverage uses the trace links of the default branch's latest analysis, not the PR branch;
  - drift rules see the two snapshots, but not the PR's individual commits (those are not stored).
- **Pull requests from forks:** the example workflow skips them, because forks do not get secrets. A fork's head
  commit is usually still readable through the base repository's tarball endpoint.
- **Slow requests:** a PR report on a large repository downloads up to two tarballs and can take a while. Hosting
  with a short request timeout may cut it off; the workflow allows 300 seconds.
- **PDF fonts:** the PDF uses built-in Latin fonts, so non-Latin text (e.g. Bangla) prints as "?". The CSV and the
  page keep it.
