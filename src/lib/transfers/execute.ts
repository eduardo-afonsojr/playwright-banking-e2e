import { ObjectId } from "mongodb";
import {
  accountsCollection,
  transactionsCollection,
} from "@/lib/db/collections";
import { INSUFFICIENT_FUNDS, validateTransfer } from "./validation";
import type { AccountDocument } from "@/types/models";

export type TransferResult =
  | {
      ok: true;
      fromAccount: AccountDocument;
      toAccount: AccountDocument;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

/**
 * Update that adds to a balance and rounds the result to cents, so float
 * error cannot build up across transfers the way it does with a bare $inc.
 */
function addToBalance(amount: number) {
  return [
    { $set: { balance: { $round: [{ $add: ["$balance", amount] }, 2] } } },
  ];
}

/**
 * Validates and executes a transfer between two accounts owned by the user.
 *
 * Note: a standalone MongoDB (no replica set) does not support multi-document
 * transactions, so the balance updates are sequential. Acceptable for a demo
 * app; a production system would use a replica set and a session transaction.
 * Each update is still atomic on its own, which is what keeps concurrent
 * transfers from overdrawing the source account.
 */
export async function executeTransfer(params: {
  userId: ObjectId;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
}): Promise<TransferResult> {
  const { userId, fromAccountId, toAccountId, amount } = params;

  if (!ObjectId.isValid(fromAccountId) || !ObjectId.isValid(toAccountId)) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "One of the accounts does not exist.",
    };
  }

  const accounts = await accountsCollection();
  const [fromAccount, toAccount] = await Promise.all([
    accounts.findOne({ _id: new ObjectId(fromAccountId), userId }),
    accounts.findOne({ _id: new ObjectId(toAccountId), userId }),
  ]);

  if (!fromAccount || !toAccount) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "One of the accounts does not exist.",
    };
  }

  const validation = validateTransfer({
    fromAccountId,
    toAccountId,
    amount,
    fromBalance: fromAccount.balance,
  });

  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.code,
      message: validation.message,
    };
  }

  const createdAt = new Date();

  // The balance validated above may already be stale, so the debit checks the
  // funds again in the same atomic operation that spends them.
  const debit = await accounts.updateOne(
    { _id: fromAccount._id, balance: { $gte: amount } },
    addToBalance(-amount),
  );
  if (debit.matchedCount === 0) {
    return { ...INSUFFICIENT_FUNDS, status: 400 };
  }
  await accounts.updateOne({ _id: toAccount._id }, addToBalance(amount));

  const transactions = await transactionsCollection();
  await transactions.insertMany([
    {
      _id: new ObjectId(),
      accountId: fromAccount._id,
      counterpartyAccountId: toAccount._id,
      type: "transfer_out",
      amount,
      description: "Transfer",
      createdAt,
    },
    {
      _id: new ObjectId(),
      accountId: toAccount._id,
      counterpartyAccountId: fromAccount._id,
      type: "transfer_in",
      amount,
      description: "Transfer",
      createdAt,
    },
  ]);

  const [updatedFrom, updatedTo] = await Promise.all([
    accounts.findOne({ _id: fromAccount._id }),
    accounts.findOne({ _id: toAccount._id }),
  ]);

  return {
    ok: true,
    fromAccount: updatedFrom as AccountDocument,
    toAccount: updatedTo as AccountDocument,
  };
}
