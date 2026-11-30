import { z } from "zod";

export const professionalActivityEventSchema = z.object({
  id: z.string().uuid(),
  patient_id: z.string().uuid(),
  patient_name: z.string().min(1),
  category: z.enum(["pain", "exercise"]),
  title: z.string(),
  summary: z.string().nullable(),
  occurred_at: z.string().datetime({ offset: true }),
  intensity: z.number().int().min(0).max(10).nullable(),
  region: z.string().nullable(),
});

export const professionalActivityResponseSchema = z.object({
  items: z.array(professionalActivityEventSchema),
});

export type ProfessionalActivityEvent = z.infer<
  typeof professionalActivityEventSchema
>;
