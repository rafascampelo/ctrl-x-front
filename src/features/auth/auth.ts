import { z } from "zod";
import { fetchJson } from "../../services/api-client.ts";
import { fetchWithSessionRefresh, reportSessionLifetime } from "../../services/session.ts";
import { crefitoNumberSchema, crefitoRegionSchema } from "../../types/care.ts";

export const userSchema = z.object({ id: z.string().uuid(), email: z.string().email(), role: z.enum(["PATIENT", "PROFESSIONAL"]) });
export type User = z.infer<typeof userSchema>;
export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(254),
  password: z.string().min(12, "Use pelo menos 12 caracteres.").max(128, "Use no máximo 128 caracteres."),
});
export const registrationSchema = credentialsSchema.extend({
  full_name: z.string().trim().min(1, "Informe seu nome.").max(200),
  role: z.enum(["PATIENT", "PROFESSIONAL"]),
  confirmation: z.string(),
  crefito_region: z.number().optional(),
  crefito_number: z.string().optional(),
}).refine((data) => data.password === data.confirmation, { path: ["confirmation"], message: "As senhas não coincidem." }).superRefine((data, context) => {
  if (data.role !== "PROFESSIONAL") return;
  for (const [field, result] of [
    ["crefito_region", crefitoRegionSchema.safeParse(data.crefito_region)],
    ["crefito_number", crefitoNumberSchema.safeParse(data.crefito_number)],
  ] as const) {
    if (!result.success) context.addIssue({ code: "custom", path: [field], message: result.error.issues[0].message });
  }
});

export class AuthError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function authRequest(path: "register", body?: object): Promise<void>;
export function authRequest(path: "login" | "me", body?: object): Promise<User>;
export async function authRequest(
  path: "login" | "register" | "me",
  body?: object,
): Promise<User | void> {
  const request = {
    method: body ? "POST" : "GET", credentials: "include", cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  } satisfies RequestInit;
  const url = `/api/v1/auth/${path}`;
  const response = path === "me"
    ? await fetchWithSessionRefresh(url, request)
    : await fetch(url, request);
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const detail = z.object({ detail: z.string() }).safeParse(payload);
    throw new AuthError(response.status, detail.success ? detail.data.detail : "Não foi possível concluir a solicitação.");
  }
  if (path === "register") return;
  const user = userSchema.parse(await response.json());
  reportSessionLifetime(response.headers.get("X-Session-Remaining"));
  return user;
}

export function dashboardPath(role: User["role"]) {
  return role === "PATIENT" ? "/patient/dashboard" : "/professional/dashboard";
}

export async function logout(): Promise<void> {
  await fetchJson(`/api/v1/auth/logout`, z.undefined(), {
    method: "POST",
    credentials: "include",
  });
}
