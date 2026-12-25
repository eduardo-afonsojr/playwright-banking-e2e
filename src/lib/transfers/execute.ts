import { ObjectId, type ClientSession } from "mongodb";
import {
  accountsCollection,
  idempotencyKeysCollection,
  transactionsCollection,
} from "@/lib/db/collections";
import { runInTransaction } from "@/lib/db/mongodb";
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

const ACCOUNT_NOT_FOUND: TransferResult = {
  ok: false,
  status: 404,
  code: "ACCOUNT_NOT_FOUND",
  message: "One of the accounts does not exist.",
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
 * The debit, the credit and the two history entries are saved together or not
 * at all, so a failure halfway through cannot make money disappear.
 *
 * A transfer repeated with the same idempotency key answers with success and
 * the current balances, without moving money again. The key is saved in the same transaction,
 * so it exists only if the transfer does.
 */
export async function executeTransfer(params: {
  userId: ObjectId;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  idempotencyKey?: string;
}): Promise<TransferResult> {
  const { userId, fromAccountId, toAccountId, amount, idempotencyKey } = params;

  if (!ObjectId.isValid(fromAccountId) || !ObjectId.isValid(toAccountId)) {
    return ACCOUNT_NOT_FOUND;
  }

  const accounts = await accountsCollection();
  const [fromAccount, toAccount] = await Promise.all([
    accounts.findOne({ _id: new ObjectId(fromAccountId), userId }),
    accounts.findOne({ _id: new ObjectId(toAccountId), userId }),
  ]);

  if (!fromAccount || !toAccount) {
    return ACCOUNT_NOT_FOUND;
  }

  const keys = await idempotencyKeysCollection();
  const keyId = idempotencyKey && `${userId.toHexString()}:${idempotencyKey}`;

  /** The answer for a key that was already used, or null for a new one. */
  async function findPrevious(
    session?: ClientSession,
  ): Promise<TransferResult | null> {
    const used = keyId && (await keys.findOne({ _id: keyId }, { session }));
    if (!used) {
      return null;
    }
    if (
      !used.fromAccountId.equals(fromAccountId) ||
      !used.toAccountId.equals(toAccountId) ||
      used.amount !== amount
    ) {
      return {
        ok: false,
        status: 422,
        code: "IDEMPOTENCY_KEY_REUSED",
        message: "This idempotency key was used for a different transfer.",
      };
    }
    const from = await accounts.findOne({ _id: used.fromAccountId }, { session });
    const to = await accounts.findOne({ _id: used.toAccountId }, { session });
    return from && to
      ? { ok: true, fromAccount: from, toAccount: to }
      : ACCOUNT_NOT_FOUND;
  }

  // Before the validation: the first request may have spent the whole
  // balance, and its repetition must not be refused for lack of funds.
  const previous = await findPrevious();
  if (previous) {
    return previous;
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

  const transactions = await transactionsCollection();
  const createdAt = new Date();

  return runInTransaction(async (session) => {
    // Again, now safe from an identical request running at the same time.
    const completed = await findPrevious(session);
    if (completed) {
      return completed;
    }

    // The balance validated above may already be stale, so the debit checks
    // the funds again in the same operation that spends them.
    const updatedFrom = await accounts.findOneAndUpdate(
      { _id: fromAccount._id, balance: { $gte: amount } },
      addToBalance(-amount),
      { session, returnDocument: "after" },
    );
    if (!updatedFrom) {
      return { ...INSUFFICIENT_FUNDS, status: 400 };
    }

    const updatedTo = await accounts.findOneAndUpdate(
      { _id: toAccount._id },
      addToBalance(amount),
      { session, returnDocument: "after" },
    );
    if (!updatedTo) {
      // Removed since it was validated: give the money back.
      await session.abortTransaction();
      return ACCOUNT_NOT_FOUND;
    }

    await transactions.insertMany(
      [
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
      ],
      { session },
    );

    if (keyId) {
      await keys.insertOne(
        {
          _id: keyId,
          userId,
          fromAccountId: fromAccount._id,
          toAccountId: toAccount._id,
          amount,
          createdAt,
        },
        { session },
      );
    }

    return { ok: true, fromAccount: updatedFrom, toAccount: updatedTo };
  });
}
