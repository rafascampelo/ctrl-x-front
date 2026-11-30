import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../src/app/api/v1/[...path]/route.ts";

function request(
  method: string,
  path: string[],
  values: Record<string, string>,
): Parameters<typeof POST>[0] {
  const url = new URL(`https://app.example.test/api/v1/${path.join("/")}`);
  return {
    method,
    headers: new Headers({
      host: "app.example.test",
      origin: "https://app.example.test",
    }),
    nextUrl: url,
    cookies: {
      get: (name: string) => values[name] === undefined
        ? undefined
        : { name, value: values[name] },
    },
    body: null,
    signal: new AbortController().signal,
  } as unknown as Parameters<typeof POST>[0];
}

function setApiUrl() {
  const previous = process.env.API_URL;
  process.env.API_URL = "https://api.example.test";
  return () => {
    if (previous === undefined) delete process.env.API_URL;
    else process.env.API_URL = previous;
  };
}

test("refresh proxy forwards and scopes both HttpOnly session cookies", async (t) => {
  const restoreApiUrl = setApiUrl();
  t.after(restoreApiUrl);
  let forwardedCookies: string | null = null;
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    "ctrlx_access=new-access; HttpOnly; Secure; Max-Age=900; Path=/; SameSite=None",
  );
  headers.append(
    "Set-Cookie",
    "ctrlx_refresh=new-refresh; HttpOnly; Secure; Max-Age=86400; Path=/api/v1/auth; SameSite=None",
  );
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    forwardedCookies = new Headers(init?.headers).get("cookie");
    return new Response(null, { status: 204, headers });
  });

  const response = await POST(
    request("POST", ["auth", "refresh"], {
      ctrlx_access: "expired-access",
      ctrlx_refresh: "opaque-refresh-value",
    }),
    { params: Promise.resolve({ path: ["auth", "refresh"] }) },
  );

  assert.equal(forwardedCookies, "ctrlx_access=expired-access; ctrlx_refresh=opaque-refresh-value");
  assert.equal(response.status, 204);
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  const access = cookies.find((cookie) => cookie.startsWith("ctrlx_access="));
  const refresh = cookies.find((cookie) => cookie.startsWith("ctrlx_refresh="));
  assert.ok(access);
  assert.ok(refresh);
  assert.match(access, /HttpOnly/i);
  assert.match(access, /Secure/i);
  assert.match(access, /SameSite=Lax/i);
  assert.match(access, /Path=\/api\/v1(?:;|$)/);
  assert.match(refresh, /HttpOnly/i);
  assert.match(refresh, /Secure/i);
  assert.match(refresh, /SameSite=Lax/i);
  assert.match(refresh, /Path=\/api\/v1\/auth(?:;|$)/);
  assert.doesNotMatch(refresh, /Domain=/i);
});

test("proxy does not forward the refresh cookie to non-refresh endpoints", async (t) => {
  const restoreApiUrl = setApiUrl();
  t.after(restoreApiUrl);
  let forwardedCookies: string | null = null;
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    forwardedCookies = new Headers(init?.headers).get("cookie");
    return Response.json({ id: "user" });
  });

  const response = await GET(
    request("GET", ["auth", "me"], {
      ctrlx_access: "access-value",
      ctrlx_refresh: "refresh-value",
    }),
    { params: Promise.resolve({ path: ["auth", "me"] }) },
  );

  assert.equal(response.status, 200);
  assert.equal(forwardedCookies, "ctrlx_access=access-value");
});
