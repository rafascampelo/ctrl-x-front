import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getPatientPrescriptionProgress,
  getProfessionalPatientPrescriptionProgress,
  logPrescriptionCompletion,
} from "../src/services/prescriptions.ts";
import { prescriptionCompletionSchema } from "../src/types/prescriptions.ts";
import { localDateKey } from "../src/features/prescriptions/local-date.ts";

const patientId = "10000000-0000-4000-8000-000000000001";
const prescriptionId = "20000000-0000-4000-8000-000000000001";
const exerciseId = "30000000-0000-4000-8000-000000000001";

test("exercise completion sends the exact exercise and occurrence date", async (context) => {
  const completion = {
    id: "40000000-0000-4000-8000-000000000001",
    prescription_id: prescriptionId,
    exercise_id: exerciseId,
    occurrence_date: "2026-11-28",
    responsible_user_id: patientId,
    completed_at: "2026-11-28T15:00:00Z",
    notes: null,
  };
  context.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, `/api/v1/me/prescriptions/${prescriptionId}/completions`);
    assert.equal(options.credentials, "include");
    assert.deepEqual(JSON.parse(options.body as string), {
      exercise_id: exerciseId,
      occurrence_date: "2026-11-28",
    });
    return Response.json(completion, { status: 201 });
  });

  assert.deepEqual(
    await logPrescriptionCompletion(prescriptionId, exerciseId, "2026-11-28"),
    completion,
  );
});

test("progress readers use the patient and professional API contracts", async (context) => {
  const progress = {
    occurrence_date: "2026-11-28",
    exercise_count: 2,
    completed_count: 1,
    completed_exercise_ids: [exerciseId],
    is_complete: false,
  };
  const urls: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return Response.json(progress);
  });

  assert.deepEqual(
    await getPatientPrescriptionProgress(prescriptionId, "2026-11-28"),
    progress,
  );
  assert.deepEqual(
    await getProfessionalPatientPrescriptionProgress(
      patientId,
      prescriptionId,
      "2026-11-28",
    ),
    progress,
  );
  assert.deepEqual(urls, [
    `/api/v1/me/prescriptions/${prescriptionId}/progress?occurrence_date=2026-11-28`,
    `/api/v1/patients/${patientId}/prescriptions/${prescriptionId}/progress?occurrence_date=2026-11-28`,
  ]);
});

test("legacy completion logs remain valid without an individual exercise", () => {
  const legacy = prescriptionCompletionSchema.parse({
    id: "40000000-0000-4000-8000-000000000001",
    prescription_id: prescriptionId,
    exercise_id: null,
    occurrence_date: "2026-11-28",
    responsible_user_id: patientId,
    completed_at: "2026-11-28T15:00:00Z",
    notes: null,
  });
  assert.equal(legacy.exercise_id, null);
});

test("local occurrence date keys preserve the user's calendar day", () => {
  assert.equal(localDateKey(new Date(2026, 10, 28, 23, 45)), "2026-11-28");
});
