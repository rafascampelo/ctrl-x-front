import { expect, test } from "@playwright/test";

const professionalId = "20000000-0000-4000-8000-000000000002";
const patientAId = "10000000-0000-4000-8000-000000000001";
const patientBId = "10000000-0000-4000-8000-000000000002";
const patientA = {
  id: patientAId,
  user_id: "30000000-0000-4000-8000-000000000001",
  full_name: "Paciente Alfa",
  role: "PATIENT",
};
const patientB = {
  id: patientBId,
  user_id: "30000000-0000-4000-8000-000000000002",
  full_name: "Paciente Beta",
  role: "PATIENT",
};

function localDateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

test("physiotherapist filters the daily activity by date and patient", async ({
  page,
}) => {
  const user = {
    id: "40000000-0000-4000-8000-000000000004",
    email: "physio@example.test",
    role: "PROFESSIONAL",
  };
  const professional = {
    id: professionalId,
    user_id: user.id,
    full_name: "Fisioterapeuta Exemplo",
    role: "PROFESSIONAL",
    crefito_region: 3,
    crefito_number: "12345-F",
    account_status: "active",
    verification_status: "verified",
  };
  const activityRequests: URL[] = [];

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: user, headers: { "X-Session-Remaining": "900" } }),
  );
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({ json: professional }),
  );
  await page.route("**/api/v1/me/professional-links**", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/patients**", (route) =>
    route.fulfill({
      json: { items: [patientA, patientB], next_cursor: null },
    }),
  );
  await page.route("**/api/v1/professional/activity**", (route) => {
    const url = new URL(route.request().url());
    activityRequests.push(url);
    const date = url.searchParams.get("date");
    const patientId = url.searchParams.get("patient_id");
    const events = [
      {
        id: "50000000-0000-4000-8000-000000000005",
        patient_id: patientAId,
        patient_name: patientA.full_name,
        category: "pain",
        title: "Registro de dor",
        summary: null,
        occurred_at: `${date}T12:00:00Z`,
        intensity: 4,
        region: "Coluna lombar",
      },
      {
        id: "60000000-0000-4000-8000-000000000006",
        patient_id: patientBId,
        patient_name: patientB.full_name,
        category: "exercise",
        title: "Flexão do ombro",
        summary: "Rotina de mobilidade",
        occurred_at: `${date}T11:00:00Z`,
        intensity: null,
        region: null,
      },
    ];
    return route.fulfill({
      json: {
        items: patientId
          ? events.filter((event) => event.patient_id === patientId)
          : events,
      },
    });
  });

  await page.goto("/professional/dashboard");

  const activity = page.getByRole("list", {
    name: "Atividade dos pacientes no dia selecionado",
  });
  await expect(page.getByRole("heading", { name: "Registros dos pacientes" }))
    .toBeVisible();
  await expect(activity.getByText("Paciente Alfa")).toBeVisible();
  await expect(activity.getByText("Paciente Beta")).toBeVisible();
  await expect(activity.getByText("Coluna lombar · intensidade 4/10"))
    .toBeVisible();
  await expect(activity.getByText("Flexão do ombro")).toBeVisible();
  await expect(activity.getByText("Prescrição: Rotina de mobilidade"))
    .toBeVisible();
  await expect(page.getByText("Carteira de pacientes", { exact: true }))
    .toHaveCount(0);
  await expect(page.getByRole("link", { name: "Laudos e exames" }))
    .toHaveCount(0);
  await expect(page.getByRole("link", { name: "Prontuários" }))
    .toHaveCount(0);

  const selectedDate = new Date();
  selectedDate.setDate(selectedDate.getDate() - 1);
  const previousDay = localDateKey(selectedDate);
  const dayResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/professional/activity") &&
      url.searchParams.get("date") === previousDay
    );
  });
  await page.getByLabel("Dia", { exact: true }).fill(previousDay);
  await dayResponse;

  const patientResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/professional/activity") &&
      url.searchParams.get("patient_id") === patientBId
    );
  });
  await page.getByLabel("Paciente", { exact: true }).selectOption(patientBId);
  await patientResponse;

  await expect(activity.getByText("Paciente Beta")).toBeVisible();
  await expect(activity.getByText("Flexão do ombro")).toBeVisible();
  await expect(activity.getByText("Paciente Alfa")).toHaveCount(0);
  const filteredRequest = activityRequests.at(-1);
  expect(filteredRequest?.searchParams.get("date")).toBe(previousDay);
  expect(filteredRequest?.searchParams.get("patient_id")).toBe(patientBId);
});
