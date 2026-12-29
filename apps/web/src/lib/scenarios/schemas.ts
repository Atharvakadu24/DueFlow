import { z } from "zod";
import { importUuidSchema } from "@/lib/imports/schemas";

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const customerDelayAssumptionSchema = z.object({
  type: z.literal("customer_delay"),
  customerId: importUuidSchema,
  delayDays: z
    .number()
    .int("Delay days must be a whole number")
    .min(1, "Delay must be at least 1 day")
    .max(84, "Delay cannot exceed 84 days"),
});

export const oneTimeExpenseAssumptionSchema = z.object({
  type: z.literal("one_time_expense"),
  label: z
    .string()
    .trim()
    .min(1, "Expense description is required")
    .max(120, "Expense description is too long"),
  date: isoDateSchema,
  amountPaise: z
    .number()
    .int("Amount must be an integer number of paise")
    .positive("Expense amount must be positive")
    .max(10_000_000_000, "Expense amount exceeds supported limit"),
});

export const invoiceTimingShiftAssumptionSchema = z.object({
  type: z.literal("invoice_timing_shift"),
  invoiceId: importUuidSchema,
  shiftDays: z
    .number()
    .int("Shift days must be a whole number")
    .min(-56, "Cannot shift earlier than 56 days")
    .max(84, "Cannot delay beyond 84 days")
    .refine((val) => val !== 0, "Timing shift cannot be zero days"),
});

export const scenarioAssumptionSchema = z.discriminatedUnion("type", [
  customerDelayAssumptionSchema,
  oneTimeExpenseAssumptionSchema,
  invoiceTimingShiftAssumptionSchema,
]);

export type ScenarioAssumption = z.infer<typeof scenarioAssumptionSchema>;

export const createScenarioSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Scenario name is required")
    .max(120, "Scenario name must be 120 characters or fewer"),
  description: z.string().trim().max(400).optional().default(""),
  assumptions: z
    .array(scenarioAssumptionSchema)
    .min(1, "Add at least one scenario assumption")
    .max(20, "A scenario can have at most 20 assumptions"),
});

export const updateScenarioSchema = z.object({
  scenarioId: importUuidSchema,
  name: z
    .string()
    .trim()
    .min(1, "Scenario name is required")
    .max(120, "Scenario name must be 120 characters or fewer"),
  description: z.string().trim().max(400).optional().default(""),
  assumptions: z
    .array(scenarioAssumptionSchema)
    .min(1, "Add at least one scenario assumption")
    .max(20, "A scenario can have at most 20 assumptions"),
});

export const deleteScenarioSchema = z.object({
  scenarioId: importUuidSchema,
});

export const runScenarioSchema = z.object({
  scenarioId: importUuidSchema.optional(),
  assumptions: z
    .array(scenarioAssumptionSchema)
    .min(1, "Add at least one scenario assumption")
    .max(20, "A scenario can have at most 20 assumptions")
    .optional(),
});
