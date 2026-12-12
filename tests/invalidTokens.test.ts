import { describe, expect, it } from "vitest";
import { assertLlmAllowed, gateCall, InMemoryCostStore, LlmNotAllowedError } from "../src/index.js";

const ctx = { action: "draft", organizationId: "acme", skipRoiCheck: true };

describe("token counts that are not numbers cannot open the cap", () => {
  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("refuses %s prompt tokens", (bad) => {
    const store = new InMemoryCostStore();
    expect(() => assertLlmAllowed("gpt-4o", bad, 10, ctx, { store, dailyHardCapUsd: 0.01 })).toThrow(
      LlmNotAllowedError,
    );
    expect(store.getDailyCommittedUsd("acme")).toBe(0);
  });

  it("a refused NaN call leaves the cap working for the next, huge call", () => {
    const store = new InMemoryCostStore();
    expect(() => assertLlmAllowed("gpt-4o", Number.NaN, 10, ctx, { store, dailyHardCapUsd: 0.01 })).toThrow();
    const gate = gateCall(
      { organizationId: "acme", action: "draft", model: "gpt-4o", promptTokens: 1e9, completionTokens: 0, expectedRevenueUpliftUsd: 0, skipRoiCheck: true },
      { store, dailyHardCapUsd: 0.01 },
    );
    expect(gate).toMatchObject({ ok: false, reason: "BUDGET_HARD_CAP_EXCEEDED" });
  });

  it("the store refuses a NaN cost", () => {
    const store = new InMemoryCostStore();
    expect(() => store.reserve("r1", "acme", Number.NaN)).toThrow();
    expect(() => store.recordSpend("acme", Number.NaN)).toThrow();
  });
});
