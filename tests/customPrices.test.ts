import { describe, expect, it } from "vitest";
import {
  assertLlmAllowed,
  gateCall,
  InMemoryCostStore,
  recordLlmSpend,
  type ModelPrice,
} from "../src/index.js";

// Prices change and every team has its own models: the caller must be able to supply the table.
const prices: Record<string, ModelPrice> = {
  "in-house-model": { inputPer1k: 0.01, outputPer1k: 0.02, tier: "TIER_1", canonical: "in-house-model" },
};

describe("caller-supplied price table", () => {
  it("prices a model that is not in the bundled table", () => {
    const store = new InMemoryCostStore();
    const gate = gateCall(
      {
        organizationId: "acme",
        action: "draft",
        model: "in-house-model",
        promptTokens: 1000,
        completionTokens: 1000,
        expectedRevenueUpliftUsd: 1,
      },
      { store, prices },
    );
    expect(gate.ok).toBe(true);
    expect(gate.predictedCostUsd).toBeCloseTo(0.03, 10);
  });

  it("replaces the bundled table, so a model missing from it fails closed", () => {
    const gate = gateCall(
      {
        organizationId: "acme",
        action: "draft",
        model: "gpt-4o-mini",
        promptTokens: 10,
        completionTokens: 10,
        expectedRevenueUpliftUsd: 1,
      },
      { store: new InMemoryCostStore(), prices },
    );
    expect(gate).toMatchObject({ ok: false, reason: "UNKNOWN_MODEL" });
  });

  it("settles actual spend with the same table", () => {
    const store = new InMemoryCostStore();
    const ctx = { action: "draft", organizationId: "acme", expectedRevenueUpliftUsd: 1 };
    const { correlationId } = assertLlmAllowed("in-house-model", 1000, 0, ctx, { store, prices });
    expect(recordLlmSpend(correlationId, ctx, "in-house-model", 2000, 0, { store, prices })).toBe(true);
    expect(store.getDailyCommittedUsd("acme")).toBeCloseTo(0.02, 10);
  });
});
