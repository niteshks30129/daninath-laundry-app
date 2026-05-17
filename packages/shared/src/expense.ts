import { z } from "zod";
import { MoneySchema } from "./invoice";

export const ExpenseCategorySchema = z.enum([
  "rent",
  "utilities",
  "fuel",
  "supplies",
  "salary",
  "misc",
  "other",
]);

export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

export const ExpenseScopeSchema = z.enum(["platform", "shop", "plant"]);

export const RecordExpenseInputSchema = z
  .object({
    scope: ExpenseScopeSchema,
    shopId: z.string().min(1).optional(),
    plantId: z.string().min(1).optional(),
    category: ExpenseCategorySchema,
    amount: MoneySchema.refine((n) => n > 0, "amount must be > 0"),
    paidAt: z.number().int().nonnegative(),
    method: z.enum(["cash", "bank"]).default("cash"),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.scope === "shop" && !data.shopId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["shopId"], message: "shopId required for scope=shop" });
    }
    if (data.scope === "plant" && !data.plantId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["plantId"], message: "plantId required for scope=plant" });
    }
  });

export type RecordExpenseInput = z.infer<typeof RecordExpenseInputSchema>;

export const ExpenseDocSchema = RecordExpenseInputSchema.and(
  z.object({
    expenseId: z.string().min(1),
    byUid: z.string().min(1),
    createdAt: z.number().int().nonnegative(),
  }),
);

export type ExpenseDoc = z.infer<typeof ExpenseDocSchema>;
