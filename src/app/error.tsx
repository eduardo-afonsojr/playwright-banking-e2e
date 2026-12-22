"use client";

/**
 * Shown when a page fails to render, for example during a database outage.
 * Next.js hides the real error from the browser in production; it is in the
 * server logs.
 */
export default function ErrorPage() {
  return (
    <main>
      <div className="card empty-state" role="alert">
        <h1>This page could not be loaded</h1>
        <p className="page-subtitle">
          Something went wrong on our side. Please try again in a few minutes.
        </p>
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    </main>
  );
}
