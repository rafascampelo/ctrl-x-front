import { z, type ZodType } from "zod";
import { fetchJson } from "./api-client.ts";
import {
  professionalActivityResponseSchema,
  type ProfessionalActivityEvent,
} from "../types/professional-activity.ts";

const activityDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    if (value.startsWith("0000")) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  });

function request<T>(
  path: string,
  schema: ZodType<T>,
  options: RequestInit = {},
) {
  return fetchJson(`/api/v1${path}`, schema, {
    ...options,
    credentials: "include",
  });
}

export function getProfessionalActivity(
  params: {
    date: string;
    timezone: string;
    patientId?: string;
  },
  signal?: AbortSignal,
) {
  const date = activityDateSchema.parse(params.date);
  const timezone = z.string().trim().min(1).max(100).parse(params.timezone);
  const query = new URLSearchParams({ date, timezone });
  if (params.patientId) {
    query.set("patient_id", z.string().uuid().parse(params.patientId));
  }
  return request<{ items: ProfessionalActivityEvent[] }>(
    `/professional/activity?${query.toString()}`,
    professionalActivityResponseSchema,
    { signal },
  );
}
