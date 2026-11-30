import type { ZodType } from "zod";
import { fetchWithSessionRefresh } from "./session.ts";

const IDEMPOTENCY_HEADER = "Idempotency-Key";
const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;
const pendingIdempotencyKeys = new Map<string, { key: string; expiresAt: number }>();

async function hashBytes(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function bodyFingerprint(body: BodyInit | null | undefined): Promise<string | null> {
  if (body === null || body === undefined) return hashBytes(new Uint8Array());
  if (typeof body === "string") return hashBytes(new TextEncoder().encode(body));
  if (body instanceof URLSearchParams) return hashBytes(new TextEncoder().encode(body.toString()));
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const parts = [];
    for (const [name, value] of body.entries()) {
      if (typeof value === "string") {
        parts.push(["field", name, value]);
      } else {
        parts.push([
          "file",
          name,
          value.name,
          value.type,
          value.size,
          await hashBytes(new Uint8Array(await value.arrayBuffer())),
        ]);
      }
    }
    return hashBytes(new TextEncoder().encode(JSON.stringify(parts)));
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return hashBytes(new Uint8Array(await body.arrayBuffer()));
  }
  return null;
}

async function attachIdempotencyKey(
  url: string | URL,
  options: RequestInit,
  headers: Headers,
) {
  const method = options.method?.toUpperCase() ?? "GET";
  const pathname = url instanceof URL ? url.pathname : new URL(url, "http://localhost").pathname;
  if (
    method !== "POST" ||
    !pathname.startsWith("/api/v1/") ||
    pathname.startsWith("/api/v1/auth/") ||
    headers.has(IDEMPOTENCY_HEADER)
  ) {
    return undefined;
  }

  const fingerprint = await bodyFingerprint(options.body);
  if (fingerprint === null) {
    headers.set(IDEMPOTENCY_HEADER, crypto.randomUUID());
    return undefined;
  }

  const signature = `${method}\0${url.toString()}\0${fingerprint}`;
  const existing = pendingIdempotencyKeys.get(signature);
  const key = existing && existing.expiresAt > Date.now()
    ? existing.key
    : crypto.randomUUID();
  pendingIdempotencyKeys.set(signature, {
    key,
    expiresAt: Date.now() + IDEMPOTENCY_KEY_TTL_MS,
  });
  headers.set(IDEMPOTENCY_HEADER, key);
  return signature;
}

function settleIdempotencyKey(signature: string | undefined, response: Response) {
  if (
    signature &&
    (response.ok || (response.status < 500 &&
      !(response.status === 409 && response.headers.has("Retry-After"))))
  ) {
    pendingIdempotencyKeys.delete(signature);
  }
}

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly detail?: string) {
    super(detail ?? `A requisição falhou (HTTP ${status}).`);
    this.name = "ApiError";
  }
}

export async function fetchJson<T>(
  url: string | URL,
  schema: ZodType<T>,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const idempotencySignature = await attachIdempotencyKey(url, options, headers);
  const response = await fetchWithSessionRefresh(url, { ...options, headers, cache: "no-store" });
  settleIdempotencyKey(idempotencySignature, response);
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const detail = payload && typeof payload === "object" && "detail" in payload && typeof payload.detail === "string"
      ? payload.detail
      : undefined;
    throw new ApiError(response.status, detail);
  }
  if (response.status === 204) return schema.parse(undefined);
  const data: unknown = await response.json();
  return schema.parse(data);
}
