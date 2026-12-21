/**
 * Property tests for the transfer rules. The example-based tests next door
 * pick a handful of amounts; these state what must hold for all of them.
 * The input space is small enough (cents up to $10,000) to check it
 * exhaustively instead of sampling.
 */
import { validateTransfer } from "@/lib/transfers/validation";

const MAX_CENTS = 1_000_000;

const accounts = { fromAccountId: "account-a", toAccountId: "account-b" };

/** First few offenders only: a million-line diff helps nobody. */
function sample(amounts: number[]): number[] {
  return amounts.slice(0, 10);
}

describe("validateTransfer properties", () => {
  it("accepts every whole-cent amount from $0.01 to $10,000.00", () => {
    const rejected: number[] = [];
    for (let cents = 1; cents <= MAX_CENTS; cents++) {
      const amount = cents / 100;
      if (
        !validateTransfer({ ...accounts, amount, fromBalance: 10_000 }).ok
      ) {
        rejected.push(amount);
      }
    }
    expect({ count: rejected.length, sample: sample(rejected) }).toEqual({
      count: 0,
      sample: [],
    });
  });

  it("rejects every amount with a tenth of a cent", () => {
    const accepted: number[] = [];
    for (let mills = 1; mills <= MAX_CENTS; mills++) {
      if (mills % 10 === 0) continue; // whole cents, covered above
      const amount = mills / 1000;
      if (validateTransfer({ ...accounts, amount, fromBalance: 10_000 }).ok) {
        accepted.push(amount);
      }
    }
    expect({ count: accepted.length, sample: sample(accepted) }).toEqual({
      count: 0,
      sample: [],
    });
  });

  it("allows spending exactly the balance, and never one cent more", () => {
    const wrong: number[] = [];
    for (let cents = 1; cents <= MAX_CENTS; cents++) {
      const fromBalance = cents / 100;
      const exact = validateTransfer({
        ...accounts,
        amount: fromBalance,
        fromBalance,
      });
      const oneCentOver = validateTransfer({
        ...accounts,
        amount: (cents + 1) / 100,
        fromBalance,
      });
      if (!exact.ok || oneCentOver.ok) wrong.push(fromBalance);
    }
    expect({ count: wrong.length, sample: sample(wrong) }).toEqual({
      count: 0,
      sample: [],
    });
  });
});
