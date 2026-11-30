import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CareArea } from "../src/features/care/care-area.tsx";
import { localDateKey } from "../src/features/prescriptions/local-date.ts";
import { PatientPrescriptions } from "../src/features/prescriptions/patient-prescriptions.tsx";

test("patient exercises show occurrence-specific completion and workout progress", () => {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const occurrenceDate = localDateKey(today);
  const previousDate = localDateKey(yesterday);
  const user = {
    id: "20000000-0000-4000-8000-000000000001",
    role: "PATIENT" as const,
    email: "patient@example.test",
  };
  const profile = {
    id: "10000000-0000-4000-8000-000000000001",
    user_id: user.id,
    full_name: "Paciente fictício",
    role: "PATIENT" as const,
  };
  const prescription = {
    id: "30000000-0000-4000-8000-000000000001",
    patient_id: profile.id,
    professional_id: "40000000-0000-4000-8000-000000000001",
    professional_name: "Fisioterapeuta fictício",
    title: "Rotina de mobilidade",
    frequency: "Diária",
    status: "active" as const,
    created_at: "2026-11-20T14:00:00Z",
    exercises: [
      {
        id: "50000000-0000-4000-8000-000000000001",
        name: "Alongamento A",
        sets: 2,
        reps: "10 repetições",
      },
      {
        id: "60000000-0000-4000-8000-000000000001",
        name: "Mobilidade B",
        sets: 1,
        reps: "30 segundos",
      },
    ],
    completions: [
      {
        id: "70000000-0000-4000-8000-000000000001",
        prescription_id: "30000000-0000-4000-8000-000000000001",
        exercise_id: "50000000-0000-4000-8000-000000000001",
        occurrence_date: occurrenceDate,
        responsible_user_id: user.id,
        completed_at: `${occurrenceDate}T15:00:00Z`,
        notes: null,
      },
      {
        id: "80000000-0000-4000-8000-000000000001",
        prescription_id: "30000000-0000-4000-8000-000000000001",
        exercise_id: "60000000-0000-4000-8000-000000000001",
        occurrence_date: previousDate,
        responsible_user_id: user.id,
        completed_at: `${previousDate}T15:00:00Z`,
        notes: null,
      },
    ],
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["auth", "me"], user);
  client.setQueryData(["care", user.id, "profile"], profile);
  client.setQueryData(["care", user.id, "links"], []);
  client.setQueryData(["care", user.id, "prescriptions"], {
    pageParams: [undefined],
    pages: [{ items: [prescription], next_cursor: null }],
  });

  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        CareArea,
        { role: "PATIENT", title: "Exercícios", description: "Seu plano" },
        createElement(PatientPrescriptions),
      ),
    ),
  );
  client.clear();

  assert.match(html, /type="date"/);
  assert.match(html, /1 de 2 exercícios/);
  assert.match(html, /aria-valuenow="50"/);
  assert.match(html, /Alongamento A: concluído nesta ocorrência/);
  assert.match(html, /Registrar Mobilidade B como concluído/);
  assert.match(html, /Mobilidade B/);
});
