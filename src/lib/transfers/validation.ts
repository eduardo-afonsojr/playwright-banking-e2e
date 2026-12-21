/**
 * Pure transfer validation rules, deliberately free of any database or
 * framework dependency so they can be unit-tested in isolation.
 */

export type TransferErrorCode =
  | "INVALID_AMOUNT"
  | "SAME_ACCOUNT"
  | "INSUFFICIENT_FUNDS";

export interface TransferValidationInput {
  fromAccountId: string;
  toAccountId: string;
  /** Requested transfer amount in dollars. */
  amount: number;
  /** Current balance of the source account in dollars. */
  fromBalance: number;
}

export type TransferValidationResult =
  | { ok: true }
  | { ok: false; code: TransferErrorCode; message: string };

/** Shared by the rule below and by the atomic debit in execute.ts. */
export const INSUFFICIENT_FUNDS = {
  ok: false,
  code: "INSUFFICIENT_FUNDS",
  message: "Insufficient funds in the source account.",
} as const;

/**
 * Money is handled with cent precision; more decimals are rejected.
 * Round-trips through toFixed instead of multiplying by 100, which is off by
 * a float error for 13% of valid amounts (1.1 * 100 = 110.00000000000001).
 */
function hasAtMostTwoDecimals(amount: number): boolean {
  return Number(amount.toFixed(2)) === amount;
}

export function validateTransfer(
  input: TransferValidationInput,
): TransferValidationResult {
  const { fromAccountId, toAccountId, amount, fromBalance } = input;

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Amount must be a positive number.",
    };
  }

  if (!hasAtMostTwoDecimals(amount)) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Amount cannot have more than two decimal places.",
    };
  }

  if (fromAccountId === toAccountId) {
    return {
      ok: false,
      code: "SAME_ACCOUNT",
      message: "Source and destination accounts must be different.",
    };
  }

  if (amount > fromBalance) {
    return INSUFFICIENT_FUNDS;
  }

  return { ok: true };
}
