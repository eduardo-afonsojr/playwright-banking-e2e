"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { formatCurrency } from "@/lib/format";
import type { AccountDto } from "@/lib/serialize";
import { useHydrated } from "./useHydrated";

/** crypto.randomUUID() would not work here on plain HTTP outside localhost. */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function TransferForm({ accounts }: { accounts: AccountDto[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [fromAccountId, setFromAccountId] = useState(accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The transfer response carries the authoritative new balances, so the
  // card updates straight from the mutation result, without waiting for
  // another server render.
  const [balances, setBalances] = useState<Record<string, number>>(() =>
    Object.fromEntries(accounts.map((account) => [account.id, account.balance])),
  );

  // The last transfer without a confirmed success. An error does not prove that
  // the money stayed put (the response may have been lost), so retrying the
  // same transfer repeats its key and the server moves the money only once.
  const unconfirmed = useRef<{ body: string; key: string } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    const body = JSON.stringify({
      fromAccountId,
      toAccountId,
      amount: Number(amount),
    });
    if (unconfirmed.current?.body !== body) {
      unconfirmed.current = { body, key: newKey() };
    }

    try {
      const response = await fetch("/api/transfers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": unconfirmed.current.key,
        },
        body,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(data?.error ?? "Transfer failed. Please try again.");
        return;
      }

      unconfirmed.current = null;
      setSuccess("Transfer completed successfully.");
      setAmount("");
      setBalances((previous) => ({
        ...previous,
        [data.fromAccount.id]: data.fromAccount.balance,
        [data.toAccount.id]: data.toAccount.balance,
      }));
      // Drops the pages the router has cached. Without this, the browser's
      // Back button restores the dashboard and history from before the
      // transfer.
      router.refresh();
    } catch {
      // Network-level failure: the request never got a response.
      setError("Transfer failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Current balances</h2>
        {/* Text stays "Name: $amount" because the E2E specs assert it. */}
        <ul className="balance-strip" data-testid="transfer-balances">
          {accounts.map((account) => (
            <li key={account.id}>
              {account.name}:{" "}
              <strong>{formatCurrency(balances[account.id])}</strong>
            </li>
          ))}
        </ul>
      </div>
      <div className="card">
        <form onSubmit={handleSubmit} data-testid="transfer-form">
      {error && (
        <div
          className="alert alert-error"
          role="alert"
          data-testid="transfer-error"
        >
          {error}
        </div>
      )}
      {/* Always rendered: screen readers only announce changes inside a
          status region that was already on the page. */}
      <div role="status">
        {success && (
          <div className="alert alert-success" data-testid="transfer-success">
            {success}
          </div>
        )}
      </div>
      {/* Locked until React controls the page. A choice made earlier would
          show on screen and then be silently undone, which could send money
          from the wrong account. */}
      <fieldset className="form-lock" disabled={!hydrated}>
      <div className="transfer-row">
        <div className="form-field">
          <label htmlFor="from-account">From</label>
          <select
            id="from-account"
            data-testid="transfer-from"
            value={fromAccountId}
            onChange={(event) => setFromAccountId(event.target.value)}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </div>
        <span className="transfer-arrow" aria-hidden="true">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14" />
            <path d="M13 6l6 6-6 6" />
          </svg>
        </span>
        <div className="form-field">
          <label htmlFor="to-account">To</label>
          <select
            id="to-account"
            data-testid="transfer-to"
            value={toAccountId}
            onChange={(event) => setToAccountId(event.target.value)}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-field">
        <label htmlFor="amount">Amount (USD)</label>
        <input
          id="amount"
          data-testid="transfer-amount"
          type="number"
          step="0.01"
          min="0"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
        {/* Quick amounts derive from the selected source account's balance,
            so the user never has to look it up or type it by hand. */}
        <div className="quick-amounts">
          {([25, 50, 100] as const).map((percent) => {
            const balance = balances[fromAccountId] ?? 0;
            const value = (
              Math.round(balance * percent) / 100
            ).toFixed(2);
            return (
              <button
                key={percent}
                type="button"
                data-testid={`transfer-quick-${percent}`}
                onClick={() => {
                  setAmount(value);
                  setError(null);
                  setSuccess(null);
                }}
              >
                {percent === 100 ? "Max" : `${percent}%`}
              </button>
            );
          })}
        </div>
      </div>
          <button
            type="submit"
            data-testid="transfer-submit"
            disabled={submitting}
          >
            {submitting ? "Transferring…" : "Transfer"}
          </button>
      </fieldset>
        </form>
      </div>
    </>
  );
}
