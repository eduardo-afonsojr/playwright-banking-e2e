# playwright-banking-e2e

[![CI](https://github.com/eduardo-afonsojr/playwright-banking-e2e/actions/workflows/ci.yml/badge.svg)](https://github.com/eduardo-afonsojr/playwright-banking-e2e/actions/workflows/ci.yml)

**Live demo:** [playwright-banking-e2e.vercel.app](https://playwright-banking-e2e.vercel.app). Sign in with `jane.doe` / `Password123!` (fictional seed data, hosted on Vercel and MongoDB Atlas free tiers).

A test-architecture showcase. The application is a small banking app (login,
accounts dashboard, transfers, transaction history) built with Next.js 16,
TypeScript and MongoDB. It is deliberately simple: it exists to be tested.
The point of this repository is the quality layer wrapped around it:

| Layer | Tooling | What it covers |
|---|---|---|
| E2E | Playwright + TypeScript, Page Object Model | User journeys (login, accounts, transfers, history filtering) in Chromium, Firefox, WebKit and on a phone, failure paths via network interception, accessibility scans |
| Unit | Jest | Business rules (transfer validation) in isolation |
| Integration | Jest + real MongoDB | API route handlers, persistence, auth |
| Component | Testing Library | Form behavior with mocked boundaries |
| API contract | Postman collection via Newman | Every endpoint, happy paths and error codes |
| CI | GitHub Actions (+ GitLab CI mirror) | Sequential quality gates, sharded E2E, report artifacts |

## The demo application

![Mini Bank dashboard](docs/app-dashboard.png)

A seeded user (`jane.doe` / `Password123!`) owns two accounts and can move
money between them. The dashboard shows total balance and recent activity,
the transfer form offers quick-amount buttons (25% / 50% / Max) derived from
the source account's balance, and the whole UI follows the OS light/dark
preference. Four API routes back the UI, all MongoDB-backed:

- `POST /api/auth/login`: credentials auth; opaque session token stored in
  MongoDB (TTL-indexed) and delivered as an httpOnly cookie. A wrong password
  and an unknown username get the same message after the same hashing work,
  so neither the text nor the timing reveals who has an account
- `GET /api/accounts`: the user's accounts and balances
- `POST /api/transfers`: validates and executes transfers (insufficient
  funds, negative/zero/sub-cent amounts, same-account, unknown account).
  Debit, credit and history are saved in one transaction, so a failure
  halfway through cannot make money disappear
- `GET /api/transactions`: history with account and date-range filters,
  paginated (`page`/`pageSize`) with a stable sort so debit/credit pairs
  sharing a timestamp never repeat or vanish across page boundaries

A single seed module (`src/lib/db/seed.ts`) resets the database to a known
state: one user, two accounts, and 12 transactions spread over 35 days so
date-range filtering has meaningful data. The CLI (`npm run seed`), the
Playwright fixtures, and the Jest integration tests all import the same
module, so test data cannot drift from the app.

### Keeping the public demo healthy

Anyone can sign in to the live demo and change its data, and MongoDB Atlas
pauses free clusters that nobody uses. A daily Vercel Cron job
(`/api/cron/reset-demo`, protected by `CRON_SECRET`) handles both: it restores
the demo user's accounts, which also keeps the cluster active and the history
dates recent.

If the database is unreachable anyway, the API answers 503 with a readable
message, pages show an error screen with a retry button, and the app
reconnects by itself once the database is back.

## Repository layout

```
├── src/                  # the application (test subject)
│   ├── app/              # pages + API route handlers
│   ├── components/       # client components (forms, nav)
│   └── lib/              # business logic, auth, db, seed
├── e2e/                  # Playwright
│   ├── pages/            # page objects (+ components/NavBar)
│   ├── fixtures/         # custom test fixture, per-worker users, test data
│   ├── setup/            # database reset
│   └── specs/            # journeys, failure paths, layout, accessibility
├── tests/                # Jest
│   ├── unit/             # transfer validation rules
│   ├── integration/      # API routes against real MongoDB
│   ├── components/       # Testing Library
│   └── helpers/          # env setup, cookie mock, api helpers
├── api-tests/            # Postman collection + environment (Newman)
├── .github/workflows/    # GitHub Actions pipeline
└── .gitlab-ci.yml        # GitLab CI mirror
```

## Architecture decisions

### Why Page Object Model

Specs read as user intent (`transferPage.submitTransfer(...)`), selectors
live in exactly one place, and the compiler enforces the contract between
specs and pages. Two conventions keep the POM honest:

- **Assertions stay in specs.** Page objects expose locators and actions;
  they never decide what "correct" looks like.
- **Shared UI is a component object.** The navigation bar appears on every
  authenticated page, so it is modeled once (`e2e/pages/components/NavBar.ts`)
  and composed into each page object instead of duplicated.

ESLint enforces the split: a selector written in a spec (`getByTestId`,
`locator` and the like) fails the lint stage of the pipeline.

A custom fixture (`e2e/fixtures/test.ts`) injects ready-made page objects
into every spec, so specs never instantiate pages by hand.

### Test data: one user per worker

Each Playwright worker creates its own user and signs in once through the
real `POST /api/auth/login`, reusing the session as storage state. Before
every test, a fixture puts that user's accounts and history back to the
seeded state. Only the login specs exercise the form, opting out with an
empty `storageState`. Logging in through the UI in every test would be slower
and would make every spec transitively depend on the login form.

### Flaky-test strategy

- **No shared mutable data.** The suite used to share a single user, and a
  transfer running in one worker could change a balance that another worker
  was about to assert. Running the transfer specs in series only narrowed the
  window: with transfers forced in the background, the dashboard spec still
  failed 4 times out of 60. With a user per worker the race cannot happen,
  and every file runs fully parallel.
- **Exact assertions.** Every test starts from a known state, so specs assert
  the exact balance or row count instead of "at least" or "whatever the API
  says right now".
- **Manufactured latency.** Pending and loading states are pinned down by
  delaying the intercepted request, not by hoping to catch them in time.
- **Traces on first retry, retries in CI only.** Locally a failure should
  fail loudly; in CI the retry captures a full trace for the HTML report.

The same thinking shows up in the Postman collection: the automatic cookie
jar is disabled on every request and the session token is sent explicitly,
because otherwise Postman silently attaches the logged-in cookie to the
*unauthenticated* 401 tests, making them order-dependent.

### Test pyramid: what runs where, and why

- **Validation rules** (`src/lib/transfers/validation.ts`) are a pure module
  with no framework or database dependency. They are unit-tested
  exhaustively, including boundaries (exact balance, $0.01, NaN, sub-cent
  precision) and rule precedence.
- **Property tests** (`*.property.test.ts`) state what must hold for every
  input instead of a chosen few: all one million cent amounts up to $10,000
  are accepted, balances stay exact to the cent over random transfer
  sequences, and concurrent transfers never overdraw an account. They
  exposed three real bugs the example-based tests had missed: a float
  comparison that rejected 13% of valid amounts ($1.10 among them), rounding
  drift in stored balances, and a race that let ten simultaneous $1,000
  transfers take a $2,500 account to -$3,500. A failing random sequence
  prints its seed; replay it with `PROPERTY_SEED=<seed> npm test`.
- **API routes** are integration-tested by calling the handlers directly as
  functions against a real MongoDB: no HTTP server, but real persistence
  and real auth. Each Jest worker gets its own database
  (`banking_test_${JEST_WORKER_ID}`), so test files parallelize safely.
  To prove that a transfer is all or nothing, the tests make MongoDB itself
  refuse the credit or the history entries through a validation rule. Before
  transfers ran in a transaction, a refused credit made $100 disappear.
- **Newman** exercises the full HTTP surface (serialization, cookies, status
  codes) against a running production build.
- **Playwright** is reserved for what only a browser can verify: journeys,
  navigation, rendered state, native form validation. It also covers
  failure paths, where `page.route()` simulates API 5xx responses, dropped
  connections and slow requests to prove the UI degrades gracefully
  (readable error, no fake success, form recovers). These specs exposed a
  real bug on their first run: neither form handled network-level failures,
  leaving the user with no feedback at all.
- **Browsers.** Every spec runs in Chromium, Firefox and WebKit, the engine
  behind Safari. No spec has a branch or a skip for a specific browser.
- **Phone layout** is not a separate suite: the same specs run again on a
  360px touch device, and `responsive.spec.ts` checks that nothing falls
  outside the screen. The first run showed that phone users could not see
  transaction amounts, and that the broken layout blocked taps on some
  buttons.
- **Accessibility** is split by what each layer can prove. axe-core scans
  every page in both themes, including error, success and empty states;
  component tests check that messages are exposed to screen readers as they
  appear. Automated rules do not replace a manual review.

## CI pipeline

```mermaid
flowchart LR
    A["Lint & typecheck"] --> B["Jest<br/>unit + integration"]
    B --> C["Newman<br/>API tests"]
    C --> D1["Playwright<br/>shard 1/2"]
    C --> D2["Playwright<br/>shard 2/2"]
    D1 --> E["Merge HTML report<br/>upload artifact"]
    D2 --> E
```

Sequential gates ordered by cost: the cheapest checks fail first. Every test
job starts MongoDB 7 from the same `docker-compose.yml` used locally: a
single-node replica set, because transactions need one. The Newman and
Playwright stages run against the **production build** (`next build` +
`next start`), not the dev server. E2E shards emit blob reports that a final
job merges into a single HTML report, published as an artifact even when a
shard fails, which is exactly when the report matters. Superseded runs on
the same branch are auto-cancelled.

### GitLab CI mirror

[`.gitlab-ci.yml`](.gitlab-ci.yml) mirrors the pipeline stage for stage. My
professional background is GitLab CI, and the mirror documents the
equivalences directly in the config:

| GitHub Actions | GitLab CI |
|---|---|
| `needs:` between jobs | `stages:` ordering |
| `strategy.matrix` shards | `parallel: 2` + `CI_NODE_INDEX/CI_NODE_TOTAL` |
| `docker compose up --wait` on `localhost` | `services:` reachable by hostname (`mongo`) |
| `playwright install --with-deps` | official `mcr.microsoft.com/playwright` image |
| upload/download artifact actions | `artifacts:` + `needs:` between jobs |

## Playwright report

![Playwright HTML report](docs/playwright-report.png)

Every push to `main` publishes the merged HTML report to GitHub Pages:
**[browse the latest report](https://eduardo-afonsojr.github.io/playwright-banking-e2e/)**.
Every run (including pull requests) also uploads it as the
`playwright-report` artifact.

## Running locally

Prerequisites: Node 24 (see `.nvmrc`), Docker (for MongoDB).

```bash
docker compose up -d --wait   # MongoDB 7 on localhost:27017
npm ci
npm run seed                  # reset the database to the known state
npm run dev                   # app on http://localhost:3000
```

Sign in with `jane.doe` / `Password123!`.

Every gate in one command, before pushing:

```bash
npm run proof             # same gates as CI, against the production build
npm run proof:fast        # lint, typecheck and Jest only
```

It stops at the first failure, uses its own database (`banking_gate`) and
refuses to run unless `MONGODB_URI` points at localhost.

The E2E tests need the browsers installed once, with
`npx playwright install chromium firefox webkit`. To test in a single one, run
`npm run test:e2e -- --project=webkit`.

Each test layer independently:

```bash
npm run lint              # ESLint
npx tsc --noEmit          # typecheck
npm test                  # Jest unit + integration (needs MongoDB up)
npm run test:api          # Newman (needs the app running on :3000)
npm run test:e2e          # Playwright (starts its own server if needed)
npm run test:e2e:report   # open the last HTML report
```
