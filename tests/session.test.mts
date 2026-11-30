import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { z } from "zod";
import { authRequest } from "../src/features/auth/auth.ts";
import { fetchJson } from "../src/services/api-client.ts";
import {
  reportSessionLifetime,
  reportSignedOut,
  reportUnauthorized,
  watchSession,
} from "../src/services/session.ts";


function observe(t: TestContext, pathname: string, broadcastChannel?: object) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const browser = Object.assign(new EventTarget(), {
    location: { pathname },
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    BroadcastChannel: broadcastChannel,
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  const expire = t.mock.fn();
  const stop = watchSession(expire);
  t.after(() => {
    stop();
    Reflect.deleteProperty(globalThis, "window");
  });
  return { expire, browser };
}

test("login starts expiry and me uses the remaining lifetime", async (t) => {
  const { expire } = observe(t, "/patient/dashboard");
  const user = { id: "10000000-0000-4000-8000-000000000001", email: "synthetic@example.test", role: "PATIENT" };
  t.mock.method(globalThis, "fetch", async (input: string) => input.endsWith("/refresh")
    ? new Response(null, { status: 204, headers: { "X-Session-Remaining": "900" } })
    : Response.json(user, { headers: { "X-Session-Remaining": input.endsWith("/login") ? "900" : "1" } }));
  await authRequest("login", { email: user.email, password: "synthetic-password" });
  t.mock.timers.tick(899_000);
  assert.equal(expire.mock.callCount(), 0);
  await authRequest("me");
  t.mock.timers.tick(999);
  assert.equal(expire.mock.callCount(), 0);
  t.mock.timers.tick(1);
  reportUnauthorized();
  assert.equal(expire.mock.callCount(), 1);
});

test("guest session lookup and invalid login leave the login form available", async (t) => {
  const { expire, browser } = observe(t, "/login");
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "Unauthorized" }, { status: 401 }));
  await assert.rejects(authRequest("me"), { status: 401 });
  assert.equal(expire.mock.callCount(), 0);
  browser.location.pathname = "/professional/dashboard";
  await assert.rejects(authRequest("login", {}), { status: 401 });
  assert.equal(expire.mock.callCount(), 0);
  await assert.rejects(fetchJson("/me/calendar", z.unknown()), { status: 401 });
  assert.equal(expire.mock.callCount(), 1);
});

test("returning to the page renews a session after timer throttling", async (t) => {
  const { expire, browser } = observe(t, "/patient/timeline");
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 204, headers: { "X-Session-Remaining": "900" } }));
  reportSessionLifetime("120");
  t.mock.timers.setTime(121_000);
  browser.dispatchEvent(new Event("pageshow"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(expire.mock.callCount(), 0);
});

test("renews and retries an authenticated mutation without losing its body", async (t) => {
  observe(t, "/patient/timeline");
  const body = JSON.stringify({ note: "unsaved draft" });
  const bodies: unknown[] = [];
  let requestCount = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    if (input.endsWith("/auth/refresh")) {
      return new Response(null, { status: 204, headers: { "X-Session-Remaining": "900" } });
    }
    bodies.push(init?.body);
    requestCount += 1;
    return requestCount === 1
      ? Response.json({ detail: "Unauthorized" }, { status: 401 })
      : Response.json({ saved: true });
  });

  assert.deepEqual(
    await fetchJson("/api/v1/notes", z.object({ saved: z.boolean() }), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }),
    { saved: true },
  );
  assert.deepEqual(bodies, [body, body]);
  assert.equal(fetch.mock.callCount(), 3);
});

test("shares a refresh request between concurrent unauthorized API calls", async (t) => {
  observe(t, "/patient/timeline");
  const counts = new Map<string, number>();
  const fetch = t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input.endsWith("/auth/refresh")) {
      return new Response(null, { status: 204, headers: { "X-Session-Remaining": "900" } });
    }
    const count = (counts.get(input) ?? 0) + 1;
    counts.set(input, count);
    return count === 1
      ? Response.json({ detail: "Unauthorized" }, { status: 401 })
      : Response.json({ ok: true });
  });

  const results = await Promise.all([
    fetchJson("/api/v1/one", z.object({ ok: z.boolean() })),
    fetchJson("/api/v1/two", z.object({ ok: z.boolean() })),
  ]);
  assert.deepEqual(results, [{ ok: true }, { ok: true }]);
  assert.equal(fetch.mock.calls.filter(({ arguments: [input] }) =>
    String(input).endsWith("/auth/refresh")).length, 1);
});

test("retries a concurrent refresh conflict without expiring the session", async (t) => {
  const { expire } = observe(t, "/patient/timeline");
  let resourceRequests = 0;
  let refreshRequests = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input.endsWith("/auth/refresh")) {
      refreshRequests += 1;
      return refreshRequests === 1
        ? Response.json({ detail: "Refresh in progress" }, { status: 409 })
        : new Response(null, { status: 204, headers: { "X-Session-Remaining": "900" } });
    }
    resourceRequests += 1;
    return resourceRequests === 1
      ? Response.json({ detail: "Unauthorized" }, { status: 401 })
      : Response.json({ ok: true });
  });

  const result = fetchJson("/api/v1/resource", z.object({ ok: z.boolean() }));
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(150);
  assert.deepEqual(await result, { ok: true });
  assert.equal(refreshRequests, 2);
  assert.equal(expire.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 4);
});

test("broadcasts successful logout and ends the session in another tab", (t) => {
  const channel = Object.assign(new EventTarget(), {
    postMessage: t.mock.fn(),
    close: t.mock.fn(),
  });
  const { expire } = observe(t, "/patient/timeline", class {
    constructor() {
      return channel;
    }
  });
  reportSessionLifetime("900");
  reportSignedOut();
  assert.equal(channel.postMessage.mock.callCount(), 1);
  assert.deepEqual(channel.postMessage.mock.calls[0].arguments, ["signed-out"]);
  assert.equal(expire.mock.callCount(), 0);

  channel.dispatchEvent(new MessageEvent("message", { data: "signed-out" }));
  assert.equal(expire.mock.callCount(), 1);
  assert.deepEqual(expire.mock.calls[0].arguments, ["signed-out"]);
  t.mock.timers.tick(900_000);
  assert.equal(expire.mock.callCount(), 1);
});
