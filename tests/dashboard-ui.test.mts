import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Dashboard } from "../src/features/auth/dashboard.tsx";
import { localDateKey } from "../src/features/prescriptions/local-date.ts";

test("professional dashboard focuses on filtered pain and exercise activity", () => {
  const user = {
    id: "20000000-0000-4000-8000-000000000002",
    role: "PROFESSIONAL" as const,
    email: "physio@example.test",
  };
  const patient = {
    id: "10000000-0000-4000-8000-000000000001",
    user_id: "30000000-0000-4000-8000-000000000003",
    full_name: "Paciente fictício",
    role: "PATIENT" as const,
  };
  const date = localDateKey(new Date());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["auth", "me"], user);
  client.setQueryData(["care", user.id, "profile"], {
    ...patient,
    id: "40000000-0000-4000-8000-000000000004",
    user_id: user.id,
    full_name: "Fisioterapeuta fictício",
    role: "PROFESSIONAL",
  });
  client.setQueryData(["care", user.id, "links"], []);
  client.setQueryData(["care", user.id, "patients", "all"], [patient]);
  client.setQueryData(
    [
      "care",
      user.id,
      "professional-activity",
      date,
      timezone,
      "all",
    ],
    {
      items: [
        {
          id: "50000000-0000-4000-8000-000000000005",
          patient_id: patient.id,
          patient_name: patient.full_name,
          category: "pain",
          title: "Registro de dor",
          summary: null,
          occurred_at: `${date}T10:00:00Z`,
          intensity: 5,
          region: "Joelho",
        },
        {
          id: "60000000-0000-4000-8000-000000000006",
          patient_id: patient.id,
          patient_name: patient.full_name,
          category: "exercise",
          title: "Mobilidade",
          summary: "Rotina matinal",
          occurred_at: `${date}T09:00:00Z`,
          intensity: null,
          region: null,
        },
      ],
    },
  );

  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(Dashboard, { role: "PROFESSIONAL" }),
    ),
  );
  client.clear();

  assert.doesNotMatch(html, /Carteira de pacientes|Selecionar paciente para atalho/);
  assert.doesNotMatch(html, /Laudos e exames|Prontuários/);
  assert.match(html, /Atividade do dia/);
  assert.match(html, /type="date"/);
  assert.match(html, /Todos os pacientes/);
  assert.match(html, /for="professional-activity-date"/);
  assert.match(html, /for="professional-activity-patient"/);
  assert.match(html, /Registros de dor/);
  assert.match(html, /Exercícios concluídos/);
  assert.match(html, /intensidade 5\/10/);
  assert.match(html, /Mobilidade/);
  assert.match(html, /Paciente fictício/);
});
