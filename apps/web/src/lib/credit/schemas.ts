import { z } from "zod";
import { importUuidSchema } from "@/lib/imports/schemas";
import { isoDateSchema } from "@/lib/scenarios/schemas";

export const evaluateCreditSchema = z
  .object({
    customerId: importUuidSchema,
    proposedAmountPaise: z
      .number()
      .int("Proposed credit amount must be an integer number of paise")
      .positive("Proposed credit amount must be greater than zero")
      .max(10_000_000_000, "Proposed credit amount exceeds supported limit"),
    proposedIssueDate: isoDateSchema,
    proposedDueDate: isoDateSchema,
  })
  .refine((data) => data.proposedDueDate >= data.proposedIssueDate, {
    message: "Due date cannot precede invoice date",
    path: ["proposedDueDate"],
  });

export type EvaluateCreditInput = z.infer<typeof evaluateCreditSchema>;
