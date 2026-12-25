"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "./useHydrated";

export function LoginForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  // The browser keeps the values, not React state: a password manager or a
  // fast typist can fill the fields before React controls the page, and state
  // would never hear about it.
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: usernameInput.current?.value,
          password: passwordInput.current?.value,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "Login failed. Please try again.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      // Network-level failure: the request never got a response.
      setError("Login failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} data-testid="login-form">
      {error && (
        <div
          className="alert alert-error"
          role="alert"
          data-testid="login-error"
        >
          {error}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="username">Username</label>
        <input
          id="username"
          data-testid="login-username"
          ref={usernameInput}
          autoComplete="username"
          required
        />
      </div>
      <div className="form-field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          data-testid="login-password"
          ref={passwordInput}
          autoComplete="current-password"
          required
        />
      </div>
      <button
        type="submit"
        className="block"
        data-testid="login-submit"
        disabled={submitting || !hydrated}
      >
        {submitting ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
