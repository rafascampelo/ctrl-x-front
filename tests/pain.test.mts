import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPainRecord,
  deletePainRecord,
  listPainRecords,
  updatePainRecord,
} from "../src/services/pain.ts";
import { ApiError } from "../src/services/api-client.ts";

process.env.TZ = "America/New_York";

const entry = {
  id: "10000000-0000-4000-8000-000000000001",
  patient_id: "20000000-0000-4000-8000-000000000002",
  region: "lombar",
  intensity: 0,
  description: null,
  occurred_at: "2026-03-08T05:30:00Z",
  created_at: "2026-03-08T06:00:00Z",
  updated_at: "2026-03-08T06:00:00Z",
};

test("creates a diary entry with the patient's cookie and valid zero intensity", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch",
    async () => Response.json(entry, { status: 201 }));
  const saved = await createPainRecord({ region: " lombar ", intensity: 0, description: " " });
  assert.equal(saved.occurred_at, entry.occurred_at);
  const [url, options] = fetchMock.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, "/api/v1/me/pain-entries");
  assert.equal(options.credentials, "include");
  assert.equal(options.method, "POST");
  assert.equal(options.cache, "no-store");
  assert.match(new Headers(options.headers).get("Idempotency-Key") ?? "", /^[0-9a-f-]{36}$/i);
  assert.deepEqual(JSON.parse(String(options.body)), { region: "lombar", intensity: 0 });
});

test("reuses the create key when the same diary request is retried after a network failure", async (t) => {
  const keys: string[] = [];
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
    requests += 1;
    if (requests === 1) throw new TypeError("Synthetic network interruption");
    return Response.json(entry, { status: 201 });
  });
  const data = { region: "retry area", intensity: 3 };

  await assert.rejects(createPainRecord(data), TypeError);
  await createPainRecord(data);

  assert.equal(keys[0], keys[1]);
});

test("lists the patient's own entries using the opaque cursor and local date boundaries", async (t) => {
  const cursor = "2026-03-08T05:30:00+00:00|" + entry.id;
  const fetchMock = t.mock.method(globalThis, "fetch",
    async () => Response.json({ items: [entry], next_cursor: cursor }));
  const signal = new AbortController().signal;
  const page = await listPainRecords({
    startDate: "2026-03-08",
    endDate: "2026-03-08",
    cursor,
  }, signal);
  assert.equal(page.items[0].occurred_at, entry.occurred_at);
  assert.equal(page.next_cursor, cursor);
  const [url, options] = fetchMock.mock.calls[0].arguments as unknown as [string, RequestInit];
  const parsed = new URL(url, "https://app.example.test");
  assert.equal(parsed.pathname, "/api/v1/me/pain-entries");
  assert.deepEqual(Object.fromEntries(parsed.searchParams), {
    limit: "20",
    cursor,
    start: "2026-03-08T05:00:00.000Z",
    end: "2026-03-09T04:00:00.000Z",
  });
  assert.equal(options.credentials, "include");
  assert.equal(options.signal, signal);
});

test("updates and deletes only the selected patient's diary entry", async (t) => {
  const calls: Array<[string, RequestInit]> = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      calls.push([url, options]);
      return options.method === "DELETE"
        ? new Response(null, { status: 204 })
        : Response.json(entry);
    },
  );

  await updatePainRecord(entry.id, {
    region: "lombar",
    intensity: 4,
    description: "  ",
    occurred_at: "2026-03-08T06:00:00Z",
  });
  await deletePainRecord(entry.id);

  assert.equal(calls[0][0], `/api/v1/pain-entries/${entry.id}`);
  assert.equal(calls[0][1].method, "PATCH");
  assert.equal(calls[0][1].credentials, "include");
  assert.deepEqual(JSON.parse(String(calls[0][1].body)), {
    region: "lombar",
    intensity: 4,
    description: null,
    occurred_at: "2026-03-08T06:00:00Z",
  });
  assert.equal(calls[1][0], `/api/v1/pain-entries/${entry.id}`);
  assert.equal(calls[1][1].method, "DELETE");
  assert.equal(calls[1][1].credentials, "include");
  assert.throws(() => deletePainRecord("invalid"));
});

test("a missing history response stays an error", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "Profile not found" }, { status: 404 }));
  await assert.rejects(listPainRecords({}), (error) =>
    error instanceof ApiError && error.status === 404);
});
