import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CareArea } from "../src/features/care/care-area.tsx";
import { PrivateDocuments } from "../src/features/documents/private-documents.tsx";

test("patient document cards expose explicit sharing, OCR validation, and pagination", () => {
  const user = {
    id: "20000000-0000-4000-8000-000000000001",
    role: "PATIENT" as const,
    email: "patient@example.test",
  };
  const professionalId = "30000000-0000-4000-8000-000000000003";
  const documentId = "40000000-0000-4000-8000-000000000004";
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["auth", "me"], user);
  client.setQueryData(["care", user.id, "links"], [
    {
      id: "50000000-0000-4000-8000-000000000005",
      patient_id: "60000000-0000-4000-8000-000000000006",
      professional_id: professionalId,
      professional: {
        full_name: "Fisioterapeuta fictício",
        email: "professional@example.test",
      },
      status: "active",
      created_at: "2026-11-20T12:00:00Z",
      accepted_at: "2026-11-21T12:00:00Z",
      revoked_at: null,
      closed_at: null,
    },
  ]);
  client.setQueryData(["care", user.id, "documents", "self"], {
    pageParams: [undefined],
    pages: [
      {
        items: [
          {
            id: documentId,
            patient_id: "60000000-0000-4000-8000-000000000006",
            uploaded_by: user.id,
            title: "Exame sintético",
            file_name: "exame.pdf",
            content_type: "application/pdf",
            size_bytes: 128,
            ocr_status: "failed",
            extracted_text: null,
            ocr_error: null,
            is_verified: false,
            professional_access_granted: false,
            verified_at: null,
            created_at: "2026-11-22T12:00:00Z",
          },
        ],
        next_cursor: "70000000-0000-4000-8000-000000000007",
      },
    ],
  });

  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        CareArea,
        { role: "PATIENT", title: "Documentos", description: "Seus exames" },
        createElement(PrivateDocuments, {}),
      ),
    ),
  );
  client.clear();

  assert.match(html, /Compartilhar com fisioterapeuta/);
  assert.match(html, /privado para Fisioterapeuta fictício/);
  assert.match(html, /Informe ao menos um caractere para revisar o texto/);
  assert.match(html, /Carregar mais documentos/);
});
