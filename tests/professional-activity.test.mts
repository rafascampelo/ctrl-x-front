import assert from "node:assert/strict";
import { test } from "node:test";
import { getProfessionalActivity } from "../src/services/professional-activity.ts";

const patientId = "10000000-0000-4000-8000-000000000001";

test("professional activity sends the day, timezone, optional patient, and abort signal", async (context) => {
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    async (_url: string, options: RequestInit) => {
      assert.equal(options.credentials, "include");
      return Response.json({ items: [] });
    },
  );
  const signal = new AbortController().signal;
  await getProfessionalActivity(
    {
      date: "2026-11-30",
      timezone: "America/Sao_Paulo",
      patientId,
    },
    signal,
  );

  const [url, options] = fetchMock.mock.calls[0].arguments as unknown as [
    string,
    RequestInit,
  ];
  assert.equal(
    new URL(url, "https://app.example.test").search,
    `?date=2026-11-30&timezone=America%2FSao_Paulo&patient_id=${patientId}`,
  );
  assert.equal(options.signal, signal);
});

test("professional activity validates filters before sending a request", () => {
  assert.throws(() =>
    getProfessionalActivity({ date: "2026-02-30", timezone: "UTC" }),
  );
  assert.throws(() =>
    getProfessionalActivity({
      date: "2026-11-30",
      timezone: "UTC",
      patientId: "not-a-uuid",
    }),
  );
});
