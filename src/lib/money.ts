/**
 * Money helpers. Amounts are ALWAYS whole pesewas (integers): GHS 150.00 is 15000.
 * Never use decimals for money: 0.1 + 0.2 is not 0.3 in floating point.
 * See docs/adr/0003-money.md.
 */

/** The largest single line allowed: GHS 100,000.00. The database enforces the same limit. */
export const MAX_LINE_PESEWAS = 10_000_000;

/**
 * Reads what a person typed ("1,500", "1500.5", "GHS 150.00") as whole pesewas.
 * Returns null if it isn't a plain amount with at most 2 decimal places.
 */
export function parseMoney(input: string | number): number | null {
  const text = String(input).trim().replace(/^(GH₵|GHS|₵)\s*/i, "").replace(/,/g, "");
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  return whole * 100 + fraction;
}

/** Shows pesewas as money, e.g. formatMoney(150050) === "GHS 1,500.50". */
export function formatMoney(pesewas: number, currency = "GHS"): string {
  const sign = pesewas < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(pesewas));
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  const fraction = String(abs % 100).padStart(2, "0");
  return `${sign}${currency} ${whole}.${fraction}`;
}

/** Pesewas as a plain number for an input box, e.g. 150050 -> "1500.50". */
export function moneyInputValue(pesewas: number): string {
  return `${Math.floor(pesewas / 100)}.${String(pesewas % 100).padStart(2, "0")}`;
}

/**
 * A percentage discount of an amount, in whole pesewas, rounded DOWN so the school never
 * gives more than it said. percentOf(10001, 10) === 1000.
 */
export function percentOf(pesewas: number, percent: number): number {
  return Math.floor((pesewas * Math.round(percent * 100)) / 10000);
}
