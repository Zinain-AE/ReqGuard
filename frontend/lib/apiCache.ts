// Shares GET requests between the components of a page, so one load does not ask the backend the same thing
// twice (the top bar, the lifecycle strip and a page often want the same data at the same moment).
//
// - Identical GETs in flight share one request.
// - A few small reads that every page repeats (who am I, the project list, a project's lifecycle counts) are
//   also kept for a few seconds after they arrive.
// - Any change (POST, PUT, PATCH, DELETE) clears everything, so a page never shows data from before its own edit.

const KEPT_FOR_MS = 10_000;
const KEPT = [/^\/auth\/me$/, /^\/projects$/, /^\/projects\/\d+\/summary$/];

type Entry = { promise: Promise<unknown>; storedAt: number | null }; // storedAt: null while in flight

let entries = new Map<string, Entry>();

export function isRead(init: RequestInit = {}): boolean {
  return (init.method ?? "GET").toUpperCase() === "GET" && init.body == null;
}

export function clearApiCache(): void {
  entries = new Map();
}

// `load` runs only when no shared or kept answer exists for `path`. Failed requests are never kept.
export function sharedRead<T>(path: string, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const found = entries.get(path);
  if (found && (found.storedAt === null || now() - found.storedAt < KEPT_FOR_MS)) return found.promise as Promise<T>;

  const store = entries;
  const entry: Entry = { promise: load(), storedAt: null };
  store.set(path, entry);
  entry.promise.then(
    () => {
      if (store.get(path) !== entry) return; // cleared meanwhile by a change
      if (KEPT.some((re) => re.test(path))) entry.storedAt = now();
      else store.delete(path);
    },
    () => {
      if (store.get(path) === entry) store.delete(path);
    },
  );
  return entry.promise as Promise<T>;
}
