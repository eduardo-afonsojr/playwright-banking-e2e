/**
 * @jest-environment jsdom
 *
 * Component tests for TransferForm: quick amounts, the messages exposed to
 * screen readers, and the balances card.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { TransferForm } from "@/components/TransferForm";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

const ACCOUNTS = [
  { id: "a1", name: "Checking", type: "checking", currency: "USD", balance: 2500 },
  { id: "a2", name: "Savings", type: "savings", currency: "USD", balance: 10000.5 },
];

describe("TransferForm quick amounts", () => {
  it("fills the amount with the source account balance on Max", async () => {
    const user = userEvent.setup();
    render(<TransferForm accounts={ACCOUNTS} />);

    await user.click(screen.getByRole("button", { name: "Max" }));

    expect(screen.getByLabelText("Amount (USD)")).toHaveValue(2500);
  });

  it("computes percentages with cent precision", async () => {
    const user = userEvent.setup();
    render(<TransferForm accounts={ACCOUNTS} />);

    await user.click(screen.getByRole("button", { name: "25%" }));
    expect(screen.getByLabelText("Amount (USD)")).toHaveValue(625);

    await user.click(screen.getByRole("button", { name: "50%" }));
    expect(screen.getByLabelText("Amount (USD)")).toHaveValue(1250);
  });

  it("recomputes from the newly selected source account", async () => {
    const user = userEvent.setup();
    render(<TransferForm accounts={ACCOUNTS} />);

    await user.selectOptions(screen.getByLabelText("From"), "a2");
    await user.click(screen.getByRole("button", { name: "50%" }));

    // 50% of 10000.50 is 5000.25: the rounding path with real cents.
    expect(screen.getByLabelText("Amount (USD)")).toHaveValue(5000.25);
  });
});

describe("TransferForm messages for screen readers", () => {
  function mockResponse(ok: boolean, body: unknown) {
    global.fetch = jest.fn().mockResolvedValue({
      ok,
      json: async () => body,
    }) as unknown as typeof fetch;
  }

  async function submitTransfer() {
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Amount (USD)"), "100");
    await user.click(screen.getByRole("button", { name: "Transfer" }));
  }

  it("announces success in a status region that already existed", async () => {
    mockResponse(true, { fromAccount: ACCOUNTS[0], toAccount: ACCOUNTS[1] });
    render(<TransferForm accounts={ACCOUNTS} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();

    await submitTransfer();

    await screen.findByText("Transfer completed successfully.");
    expect(status).toHaveTextContent("Transfer completed successfully.");
  });

  it("announces a failure as an alert", async () => {
    mockResponse(false, { error: "Insufficient funds." });
    render(<TransferForm accounts={ACCOUNTS} />);

    await submitTransfer();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Insufficient funds.",
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("TransferForm balances", () => {
  it("updates the balances card from the transfer response", async () => {
    const user = userEvent.setup();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        fromAccount: { ...ACCOUNTS[0], balance: 2400 },
        toAccount: { ...ACCOUNTS[1], balance: 10100.5 },
      }),
    }) as unknown as typeof fetch;
    render(<TransferForm accounts={ACCOUNTS} />);

    await user.type(screen.getByLabelText("Amount (USD)"), "100");
    await user.click(screen.getByRole("button", { name: "Transfer" }));

    expect(
      await screen.findByText("Transfer completed successfully."),
    ).toBeInTheDocument();
    // The card reflects the authoritative balances from the API response.
    expect(screen.getByTestId("transfer-balances")).toHaveTextContent(
      "Checking: $2,400.00",
    );
    expect(screen.getByTestId("transfer-balances")).toHaveTextContent(
      "Savings: $10,100.50",
    );
    // Pages cached before the transfer are discarded.
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("TransferForm idempotency key", () => {
  it("repeats the key only when retrying the same transfer", async () => {
    const user = userEvent.setup();
    const succeed = {
      ok: true,
      json: async () => ({ fromAccount: ACCOUNTS[0], toAccount: ACCOUNTS[1] }),
    };
    const request = jest
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(succeed);
    global.fetch = request as unknown as typeof fetch;
    render(<TransferForm accounts={ACCOUNTS} />);
    const amount = screen.getByLabelText("Amount (USD)");
    const submit = screen.getByRole("button", { name: "Transfer" });

    await user.type(amount, "100");
    await user.click(submit); // Fails.
    await screen.findByRole("alert");
    await user.click(submit); // Same transfer, fails again.
    await screen.findByRole("alert");
    await user.clear(amount);
    await user.type(amount, "200");
    await user.click(submit); // Another amount, succeeds.
    await screen.findByText("Transfer completed successfully.");
    await user.type(amount, "200");
    await user.click(submit); // A new transfer that happens to be equal.
    await screen.findByText("Transfer completed successfully.");

    const keys = request.mock.calls.map(
      ([, options]) => options.headers["Idempotency-Key"],
    );
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(3);
  });
});
