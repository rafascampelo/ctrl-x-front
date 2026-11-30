import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CareArea } from "../src/features/care/care-area.tsx";
import { PainDiary } from "../src/features/pain/pain-diary.tsx";

test("patient pain history exposes edit and confirmed delete actions", () => {
  const user = {
    id: "20000000-0000-4000-8000-000000000001",
    role: "PATIENT" as const,
    email: "patient@example.test",
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["auth", "me"], user);
  client.setQueryData(
    ["care", user.id, "pain-records", { startDate: "", endDate: "" }],
    {
      pageParams: [undefined],
      pages: [
        {
          items: [
            {
              id: "30000000-0000-4000-8000-000000000003",
              patient_id: "40000000-0000-4000-8000-000000000004",
              region: "lombar",
              intensity: 4,
              description: "Dor ao caminhar",
              occurred_at: "2026-11-20T14:00:00Z",
              created_at: "2026-11-20T14:00:00Z",
              updated_at: "2026-11-20T14:00:00Z",
            },
          ],
          next_cursor: null,
        },
      ],
    },
  );

  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        CareArea,
        { role: "PATIENT", title: "Diário", description: "Histórico de dor" },
        createElement(PainDiary),
      ),
    ),
  );
  client.clear();

  assert.match(html, /Editar registro de dor: Coluna Lombar/);
  assert.match(html, /Excluir registro de dor: Coluna Lombar/);
});
