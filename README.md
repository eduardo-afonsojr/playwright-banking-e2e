# playwright-banking-e2e

[![CI](https://github.com/eduardo-afonsojr/playwright-banking-e2e/actions/workflows/ci.yml/badge.svg)](https://github.com/eduardo-afonsojr/playwright-banking-e2e/actions/workflows/ci.yml)

A small banking app, and the test suite that keeps its money correct. The app
(Next.js 16, TypeScript, MongoDB) is simple on purpose: the tests are the
point of this repository.

**[Live demo](https://playwright-banking-e2e.vercel.app)** (sign in with `jane.doe` / `Password123!`, fictional data) ·
**[Latest test report](https://eduardo-afonsojr.github.io/playwright-banking-e2e/)** ·
**[Testing strategy](docs/testing-strategy.md)**

![Mini Bank dashboard](docs/app-dashboard.png)

## Real bugs, now covered by tests

All of these were in this app. Each one was fixed and has a test that fails if
it comes back.

| Bug | Test that covers it |
|---|---|
| Ten simultaneous $1,000 transfers took a $2,500 account to -$3,500 | [Property test](tests/integration/transfers.property.test.ts) with concurrent requests |
| A failure halfway through a transfer made $100 disappear | [Integration test](tests/integration/transfers.test.ts) where MongoDB itself refuses the second write |
| Retrying a transfer whose response was lost charged the user twice | [E2E test](e2e/specs/failure-paths.spec.ts) that drops the response after the server saves it |
| On a slow connection, a source account chosen before the page finished loading was silently switched back | [E2E test](e2e/specs/early-input.spec.ts) that holds the scripts back |
| 13% of valid amounts were rejected, $1.10 among them | [Property test](tests/unit/transfer-validation.property.test.ts) over one million amounts |
| The Back button showed the balance from before the transfer | [E2E test](e2e/specs/back-button.spec.ts) |
| Phone users could not see transaction amounts | [Layout test](e2e/specs/responsive.spec.ts) on a 360px screen |
| When the connection dropped, the forms showed no error at all | [E2E test](e2e/specs/failure-paths.spec.ts) with network interception |
| Login response time revealed which usernames exist | [Integration test](tests/integration/auth-login.test.ts) |

## What is tested, and where

| Layer | Tooling | What it covers |
|---|---|---|
| E2E | Playwright + TypeScript, Page Object Model | User journeys (login, accounts, transfers, history filtering) in Chromium, Firefox, WebKit and on a phone, failure paths via network interception, accessibility scans |
| Unit | Jest | Business rules (transfer validation) in isolation |
| Integration | Jest + real MongoDB | API route handlers, persistence, auth |
| Component | Testing Library | Form behavior with mocked boundaries |
| API contract | Postman collection via Newman | Every endpoint, happy paths and error codes |
| CI | GitHub Actions (+ GitLab CI mirror) | Sequential quality gates, sharded E2E, report artifacts |

What makes the suite reliable:

- **No shared data.** Each Playwright worker has its own user, reset before
  every test, so everything runs in parallel with exact assertions.
- **Real dependencies.** Integration tests use a real MongoDB, and API and E2E
  tests run against the production build.
- **Enforced structure.** ESLint fails the pipeline if a spec contains a
  selector: they belong in page objects.

The reasoning and the trade-offs are in the
[testing strategy](docs/testing-strategy.md).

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

A pull request is required to change `main`, and it can only be merged when
every test job is green. The same pipeline is also written for
[GitLab CI](.gitlab-ci.yml), with the
[equivalences explained](docs/testing-strategy.md#gitlab-ci-mirror).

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
