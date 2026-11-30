import assert from "node:assert/strict";
import { test } from "node:test";
import {
  grantDocumentAccess,
  listDocuments,
  revokeDocumentAccess,
} from "../src/services/documents.ts";
import { verifyOcrSchema } from "../src/types/documents.ts";

const documentId = "10000000-0000-4000-8000-000000000001";
const professionalId = "20000000-0000-4000-8000-000000000002";
const document = {
  id: documentId,
  patient_id: "30000000-0000-4000-8000-000000000003",
  uploaded_by: "40000000-0000-4000-8000-000000000004",
  title: "Exame sintético",
  file_name: "exame.pdf",
  content_type: "application/pdf",
  size_bytes: 128,
  ocr_status: "completed",
  extracted_text: "Texto fictício",
  is_verified: false,
  professional_access_granted: false,
  verified_at: null,
  created_at: "2026-11-30T12:00:00Z",
};

test("documents expose the active-professional grant state and preserve pagination", async (context) => {
  const cursor = "50000000-0000-4000-8000-000000000005";
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.equal(options.credentials, "include");
      return Response.json({ items: [document], next_cursor: cursor });
    },
  );
  const signal = new AbortController().signal;
  const page = await listDocuments({ cursor }, signal);

  assert.equal(page.items[0].professional_access_granted, false);
  assert.equal(page.next_cursor, cursor);
  const [url, options] = fetchMock.mock.calls[0].arguments as unknown as [
    string,
    RequestInit,
  ];
  assert.equal(
    new URL(url, "https://app.example.test").search,
    `?limit=20&cursor=${cursor}`,
  );
  assert.equal(options.signal, signal);
});

test("document access controls use the patient-only grant and revoke routes", async (context) => {
  const calls: Array<[string, RequestInit]> = [];
  context.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      calls.push([url, options]);
      return new Response(null, { status: 204 });
    },
  );

  assert.equal(await grantDocumentAccess(documentId, professionalId), undefined);
  assert.equal(await revokeDocumentAccess(documentId, professionalId), undefined);

  assert.deepEqual(
    calls.map(([url, options]) => [url, options.method, options.credentials]),
    [
      [
        `/api/v1/documents/${documentId}/access/${professionalId}`,
        "POST",
        "include",
      ],
      [
        `/api/v1/documents/${documentId}/access/${professionalId}`,
        "DELETE",
        "include",
      ],
    ],
  );
});

test("OCR review rejects empty and whitespace-only text before sending", () => {
  assert.equal(
    verifyOcrSchema.safeParse({ extracted_text: "" }).success,
    false,
  );
  assert.equal(
    verifyOcrSchema.safeParse({ extracted_text: "   \n " }).success,
    false,
  );
  assert.deepEqual(
    verifyOcrSchema.parse({ extracted_text: "  texto revisado  " }),
    { extracted_text: "texto revisado" },
  );
});
