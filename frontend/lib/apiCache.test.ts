// Run with: npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { clearApiCache, isRead, sharedRead } from "./apiCache.ts";

beforeEach(() => clearApiCache());

function counter<T>(value: T) {
  let calls = 0;
  return {
    load: () => {
      calls += 1;
      return Promise.resolve(value);
    },
    get calls() {
      return calls;
    },
  };
}

test("identical reads in flight share one request", async () => {
  const c = counter([1, 2]);
  const [a, b] = await Promise.all([sharedRead("/projects/3/tasks", c.load), sharedRead("/projects/3/tasks", c.load)]);
  assert.deepEqual(a, [1, 2]);
  assert.equal(a, b);
  assert.equal(c.calls, 1);
});

test("a finished read is asked again, unless it is one of the kept ones", async () => {
  const tasks = counter("board");
  await sharedRead("/projects/3/tasks", tasks.load);
  await sharedRead("/projects/3/tasks", tasks.load);
  assert.equal(tasks.calls, 2);

  const summary = counter("counts");
  await sharedRead("/projects/3/summary", summary.load);
  await sharedRead("/projects/3/summary", summary.load);
  assert.equal(summary.calls, 1);
});

test("kept reads expire after ten seconds", async () => {
  let clock = 0;
  const me = counter("me");
  await sharedRead("/auth/me", me.load, () => clock);
  clock = 9_999;
  await sharedRead("/auth/me", me.load, () => clock);
  assert.equal(me.calls, 1);
  clock = 10_000;
  await sharedRead("/auth/me", me.load, () => clock);
  assert.equal(me.calls, 2);
});

test("a change clears everything, also a read still in flight", async () => {
  const projects = counter(["p"]);
  const first = sharedRead("/projects", projects.load);
  clearApiCache();
  await first;
  await sharedRead("/projects", projects.load);
  assert.equal(projects.calls, 2);
});

test("failed reads are not kept", async () => {
  let calls = 0;
  const failing = () => {
    calls += 1;
    return Promise.reject(new Error("down"));
  };
  await assert.rejects(sharedRead("/projects", failing));
  await assert.rejects(sharedRead("/projects", failing));
  assert.equal(calls, 2);
});

test("only GETs without a body are reads", () => {
  assert.equal(isRead(), true);
  assert.equal(isRead({ method: "get" }), true);
  assert.equal(isRead({ method: "POST", body: "{}" }), false);
  assert.equal(isRead({ method: "DELETE" }), false);
});
