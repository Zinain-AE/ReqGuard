// Run with: npm test. Renders the Step 12 report view to HTML: the verdict with its reasons and disclaimer, the AI
// summary marked as a suggestion, tiles, the sections and the export links; and the past reports list.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReleaseReport } from "@/lib/api";
import { reportExportUrl } from "@/lib/api";
import ReportView, { ReportRange } from "./ReportView";
import { PastReports } from "./SidePanels";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);

function report(overrides: Partial<ReleaseReport> = {}): ReleaseReport {
  return {
    id: 12,
    created_at: "2026-11-30T10:00:00Z",
    created_by: "Lead",
    trigger: "pr",
    verdict: "not_ready",
    verdict_label: "Not ready",
    reasons: [
      { rule: "NR-1", level: "not_ready", text: "1 open high-severity finding in this range need a check." },
      { rule: "NA-3", level: "needs_attention", text: "Potential test gap: no linked tests for REQ-003." },
    ],
    disclaimer: "This verdict comes from fixed rules over stored data. It is not proof that the release is safe.",
    summary_text: "The rules flag a possible test gap for REQ-003.",
    summary_origin: "ai",
    summary_status: "suggested",
    content: {
      project: { id: 1, name: "Acme Shop" },
      repository: { full_name: "acme/shop", url: "https://github.com/acme/shop", default_branch: "main" },
      range: {
        run_id: 3,
        base_sha: BASE,
        head_sha: HEAD,
        base_title: null,
        head_title: "Finish the export",
        pr_number: 7,
        pr_title: "Finish the export",
        pr_url: "https://github.com/acme/shop/pull/7",
      },
      summary: {
        requirements: { total: 4, by_status: { accepted: 3, suggested: 1 }, approved: 3 },
        coverage: { total: 3, counts: { code_and_tests: 2, code_only: 1 } },
        findings: { open: { high: 1, medium: 0, low: 2 }, acknowledged: { high: 0, medium: 1, low: 0 }, dismissed: 0 },
        requirement_findings: { open: { high: 1, medium: 2, low: 0 }, high_requirements: ["REQ-019"] },
        clarifications: { total: 2, answered: 1, unanswered: 1 },
        tasks: { total: 3, by_status: { done: 1, assigned: 2 } },
      },
      without_tests: [
        { code: "REQ-003", statement: "The admin shall export the sales report.", coverage: "code_only", reason: "No test linked." },
      ],
      findings: [
        {
          id: 5,
          severity: "high",
          status: "open",
          category: "test_gap",
          rule: "test_gap",
          title: "Code linked to REQ-003 changed without a test change: possible test gap",
          message: "app/broken.py changed.",
          recommended_check: "Check that a test covers app/broken.py.",
          requirement_code: "REQ-003",
          files: [{ path: "app/broken.py", change: "modified" }],
          functions: [],
          tests: [],
          note: null,
        },
      ],
      coverage: [
        {
          code: "REQ-001",
          statement: "The customer shall sign in.",
          module: null,
          coverage: "code_and_tests",
          reason: "Code and tests are linked.",
          tests: ["tests/test_auth.py::test_login"],
          criteria_covered: 0,
          criteria_total: 0,
        },
      ],
      impact: {
        counts: { modified: 1, functions: 1, affected: 0 },
        files: [{ path: "app/broken.py", change: "modified" }],
        files_total: 1,
        requirements: [{ code: "REQ-003", direct: true }],
        dependency_files: [],
      },
      notices: ["Coverage uses the trace links from the latest analysis of main, not the pull request's branch."],
    },
    ...overrides,
  };
}

test("the verdict, reasons and disclaimer come first", () => {
  const html = renderToStaticMarkup(<ReportView projectId="1" report={report()} />);
  const verdictAt = html.indexOf(">Not ready<");
  assert.ok(verdictAt > 0 && verdictAt < html.indexOf("Approved requirements without tests"));
  assert.match(html, /text-danger/);
  assert.match(html, /Potential test gap: no linked tests for REQ-003\./);
  assert.match(html, />NR-1</);
  assert.match(html, /not proof that the release is safe/);
});

test("the AI summary is marked as a suggestion", () => {
  const html = renderToStaticMarkup(<ReportView projectId="1" report={report()} />);
  assert.match(html, /Summary · AI suggestion/);
  assert.match(html, /The rules flag a possible test gap for REQ-003\./);
  const without = renderToStaticMarkup(<ReportView projectId="1" report={report({ summary_text: null })} />);
  assert.doesNotMatch(without, /AI suggestion/);
});

test("tiles, sections, range and export links", () => {
  const html = renderToStaticMarkup(<ReportView projectId="1" report={report()} />);
  assert.match(html, />3 \/ 4</); // approved of total
  // 4 tiles as in docs/design/Reports.html; the other counts follow in one line
  assert.match(html, /Approved requirements<[\s\S]*Approved without tests<[\s\S]*Code findings H \/ M \/ L<[\s\S]*Requirement findings H \/ M \/ L</);
  assert.match(html, /Verified requirements <span[^>]*>0\/3<\/span>/);
  assert.match(html, />1 \/ 0 \/ 2</); // code findings H / M / L
  assert.match(html, /possible test gap/);
  assert.match(html, /Check: <\/span>Check that a test covers app\/broken.py\./);
  assert.match(html, /tests\/test_auth.py::test_login/);
  assert.match(html, /Code \+ tests/);
  assert.match(html, /not the pull request&#x27;s branch/);
  assert.ok(html.includes(`href="${reportExportUrl("1", 12, "csv")}"`));
  assert.equal(reportExportUrl("1", 12, "pdf"), "/api/backend/projects/1/reports/12/export.pdf");

  // The range goes in the page header
  const range = renderToStaticMarkup(<ReportRange report={report()} />);
  assert.match(range, />pull request #7</);
  assert.match(range, />bbbbbbb</);
  assert.match(range, />aaaaaaa</);
});

test("the Not ready dot pulses, the others do not", () => {
  assert.match(renderToStaticMarkup(<ReportView projectId="1" report={report()} />), /class="[^"]*alarm/);
  const ok = report({ verdict: "ready_to_review", verdict_label: "Ready to review", reasons: [] });
  assert.doesNotMatch(renderToStaticMarkup(<ReportView projectId="1" report={ok} />), /alarm/);
});

test("requirement findings are counted apart from code findings", () => {
  const nr2 = report({
    reasons: [
      { rule: "NR-2", level: "not_ready", text: "Approved requirement(s) with an open high-severity requirement finding: REQ-019." },
    ],
  });
  nr2.content = {
    ...nr2.content,
    findings: [],
    summary: { ...nr2.content.summary, findings: { open: { high: 0, medium: 0, low: 0 }, acknowledged: {}, dismissed: 0 } },
  };
  const html = renderToStaticMarkup(<ReportView projectId="1" report={nr2} />);
  assert.match(html, />0 \/ 0 \/ 0<\/div>[\s\S]*Code findings H \/ M \/ L/);
  assert.match(html, />1 \/ 2 \/ 0<\/div>[\s\S]*Requirement findings H \/ M \/ L[\s\S]*High: REQ-019/);
  assert.match(html, /open high-severity requirement finding: REQ-019/);
  assert.match(html, /With a high one:[\s\S]*>REQ-019</);
  assert.match(html, /href="\/requirements"/);

  const older = report();
  older.content = { ...older.content, summary: { ...older.content.summary, requirement_findings: null } };
  const oldHtml = renderToStaticMarkup(<ReportView projectId="1" report={older} />);
  assert.match(oldHtml, />—<\/div>[\s\S]*Requirement findings H \/ M \/ L/);
  assert.match(oldHtml, /Not counted in this report/);
});

test("a report without findings still says it is not proof of safety", () => {
  const empty = report({ verdict: "ready_to_review", verdict_label: "Ready to review", reasons: [] });
  empty.content = { ...empty.content, findings: [], without_tests: [] };
  const html = renderToStaticMarkup(<ReportView projectId="1" report={empty} />);
  assert.match(html, /text-ok/);
  assert.match(html, /No verdict rule fired\./);
  assert.match(html, /That does not mean the release is safe\./);
  assert.match(html, /Every approved requirement has at least one linked test\./);
});

test("past reports list the verdict, trigger and range", () => {
  const html = renderToStaticMarkup(
    <PastReports
      selected={12}
      onSelect={() => undefined}
      reports={[
        {
          id: 12,
          created_at: "2026-11-30T10:00:00Z",
          trigger: "ci",
          verdict: "needs_attention",
          verdict_label: "Needs attention",
          base_sha: BASE,
          head_sha: HEAD,
          pr_number: 7,
          open_high: 0,
          open_medium: 2,
          requirement_high: 1,
          approved: 3,
        },
      ]}
    />,
  );
  assert.match(html, /Needs attention/);
  assert.match(html, /GitHub Actions · PR #7/);
  assert.match(html, /bbbbbbb\.\.aaaaaaa/);
  assert.match(html, /Code H 0 · M 2 · Req\. H 1/);
  assert.match(html, /aria-current="true"/);
});
