import { z, type ZodType } from "zod";
import { fetchJson } from "./api-client";
import {
  clinicalDocumentPageSchema,
  clinicalDocumentSchema,
  verifyOcrSchema,
  type VerifyOcrInput,
} from "@/types/documents";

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

export function listDocuments(
  params: { patientId?: string; cursor?: string },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ limit: "20" });
  if (params.patientId) {
    query.set("patient_id", z.string().uuid().parse(params.patientId));
  }
  if (params.cursor) query.set("cursor", z.string().uuid().parse(params.cursor));

  return request(`/documents?${query.toString()}`, clinicalDocumentPageSchema, {
    signal,
  });
}

export async function uploadClinicalDocument(params: {
  title: string;
  file: File;
  patientId?: string;
}) {
  const formData = new FormData();
  formData.append("title", params.title.trim());
  formData.append("file", params.file);
  if (params.patientId) {
    formData.append("patient_id", z.string().uuid().parse(params.patientId));
  }

  return request("/documents", clinicalDocumentSchema, {
    method: "POST",
    body: formData,
  });
}

export function verifyDocumentOcr(documentId: string, input: VerifyOcrInput) {
  const id = z.string().uuid().parse(documentId);
  const parsed = verifyOcrSchema.parse(input);
  return request(`/documents/${id}/verify`, clinicalDocumentSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed),
  });
}

export function grantDocumentAccess(documentId: string, professionalId: string) {
  const document = z.string().uuid().parse(documentId);
  const professional = z.string().uuid().parse(professionalId);
  return request(
    `/documents/${document}/access/${professional}`,
    z.undefined(),
    { method: "POST" },
  );
}

export function revokeDocumentAccess(documentId: string, professionalId: string) {
  const document = z.string().uuid().parse(documentId);
  const professional = z.string().uuid().parse(professionalId);
  return request(
    `/documents/${document}/access/${professional}`,
    z.undefined(),
    { method: "DELETE" },
  );
}

export function getDocumentDownloadUrl(documentId: string) {
  const id = z.string().uuid().parse(documentId);
  return `/api/v1/documents/${id}/download`;
}