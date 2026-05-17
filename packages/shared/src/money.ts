import { z } from "zod";

/**
 * Non-negative monetary value, rounded to two decimal places. Kept in
 * its own module (with zero internal deps) so other schemas can import
 * it without participating in any cycle through `invoice.ts`.
 */
export const MoneySchema = z
  .number()
  .finite()
  .nonnegative()
  .transform((n) => Math.round(n * 100) / 100);
