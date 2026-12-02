// Page load timings: loads each dashboard page in headless Chromium, signed in, and times its API calls.
//
// Needs the backend and the frontend running (production build: npm run build && npm run start) and Playwright,
// installed outside the repo: npm i playwright && npx playwright install chromium.
// Usage: RG_TOKEN=<session token> RG_PROJECT=3 node page_timings.mjs <out.json> [loads per page]
// Each page gets one warm-up load, then the given number of loads (5 by default). "ready_ms" is the median time
// from navigation to the end of the page's last API call.
import { chromium } from "playwright";
import fs from "node:fs";

const out = process.argv[2] ?? "page_timings.json";
const RUNS = Number(process.argv[3] ?? 5);
const BASE = process.env.RG_FRONTEND ?? "http://localhost:3000";
const token = process.env.RG_TOKEN;
const project = process.env.RG_PROJECT ?? "3";
if (!token) throw new Error("Set RG_TOKEN to a session token");
const PAGES = ["home", "requirements", "messages", "tasks", "traceability", "analysis", "reports"];

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const browser = await chromium.launch();
async function loadOnce(name) {
  const context = await browser.newContext();
  await context.addCookies([{ name: "rg_token", value: token, url: BASE }]);
  await context.addInitScript((id) => localStorage.setItem("rg_project", id), project);
  const page = await context.newPage();
  // Do not change the account's state: the Messages page marks messages seen on load
  await page.route("**/messages/seen", (route) => route.fulfill({ status: 204, body: "" }));
  const calls = [];
  const t0 = Date.now();
  page.on("requestfinished", (req) => {
    const url = req.url();
    if (!url.includes("/api/backend/")) return;
    calls.push({ path: url.split("/api/backend")[1], ms: Math.round(req.timing().responseEnd), end: Date.now() - t0 });
  });
  await page.goto(`${BASE}/${name}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await context.close();
  return { lastEnd: Math.max(0, ...calls.map((c) => c.end)), calls };
}

const results = {};
for (const name of PAGES) {
  await loadOnce(name); // warm-up
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await loadOnce(name));
  const byPath = {};
  for (const r of runs) for (const c of r.calls) (byPath[c.path] ??= []).push(c.ms);
  results[name] = {
    ready_ms: median(runs.map((r) => r.lastEnd)),
    requests: median(runs.map((r) => r.calls.length)),
    calls: Object.fromEntries(
      Object.entries(byPath).map(([p, ms]) => [p, { per_load: ms.length / RUNS, median_ms: median(ms) }]),
    ),
  };
  console.log(`${name.padEnd(13)} ready=${results[name].ready_ms}ms requests=${results[name].requests}`);
}
await browser.close();
fs.writeFileSync(out, JSON.stringify(results, null, 2));
