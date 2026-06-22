/**
 * Indian-style currency-amount → words. Lakhs + crores scale, not the
 * thousands-millions scale.
 *
 *   12000   → "Twelve Thousand"
 *   123456  → "One Lakh Twenty Three Thousand Four Hundred Fifty Six"
 *   100000  → "One Lakh"
 *   1234567 → "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven"
 *   0       → "Zero"
 *
 * Passing a non-finite value returns an empty string. Decimals are
 * rounded to two paise; "Paise" suffix is appended when present.
 */

const ONES = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const;

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const;

function under1000(n: number): string {
  // n is 0..999
  if (n === 0) return "";
  if (n < 20) return ONES[n]!;
  if (n < 100) {
    const t = TENS[Math.floor(n / 10)]!;
    const o = n % 10;
    return o === 0 ? t : `${t} ${ONES[o]!}`;
  }
  const h = ONES[Math.floor(n / 100)]!;
  const rest = n % 100;
  return rest === 0 ? `${h} Hundred` : `${h} Hundred ${under1000(rest)}`;
}

function rupeesToWords(n: number): string {
  if (n === 0) return "Zero";
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore > 0) parts.push(`${under1000(crore)} Crore`);
  if (lakh > 0) parts.push(`${under1000(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${under1000(thousand)} Thousand`);
  if (rest > 0) parts.push(under1000(rest));
  return parts.join(" ");
}

/**
 * Format an INR amount as words. Adds " Rupees" suffix and (if paise > 0)
 * " and X Paise" tail. Empty string for non-finite / negative.
 */
export function amountToWordsIN(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return "";
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  const head = `${rupeesToWords(rupees)} Rupees`;
  if (paise > 0) {
    return `${head} and ${rupeesToWords(paise)} Paise`;
  }
  return head;
}
