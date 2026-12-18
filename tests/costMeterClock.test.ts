import { describe, expect, it } from "vitest";
import { InMemoryCostStore } from "../src/costMeter.js";
import { gateCall } from "../src/costGate.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("InMemoryCostStore retention follows the wall clock", () => {
  // The gate reads "today" from the wall clock. A spend dated far in the future (a bug, a bad
  // clock on a caller) must not push the retention forward and erase today's totals: that would
  // open the hard cap.
  it("keeps today's spend when a later spend is dated far in the future", () => {
    const store = new InMemoryCostStore();
    store.recordSpend("acme", 40);

    store.recordSpend("acme", 1, new Date(Date.now() + 400 * DAY_MS));
    store.recordSpend("acme", 5);

    expect(store.getDailySpendUsd("acme")).toBe(45);
    const verdict = gateCall(
      { organizationId: "acme", action: "draft", model: "gpt-4o-mini", promptTokens: 10, completionTokens: 10, expectedRevenueUpliftUsd: 100 },
      { store, dailyHardCapUsd: 45 },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe("BUDGET_HARD_CAP_EXCEEDED");
  });

  // retainDays used to accept any integer. Past roughly 380 000 days the cutoff stops being a date
  // ("931-..." or "NaN-NaN-NaN"), every real day sorts below it, and the store drops all spend:
  // the gate then reads zero and lets everything through.
  it("refuses a retainDays so large that the cutoff would stop being a date", () => {
    expect(() => new InMemoryCostStore({ retainDays: Number.MAX_SAFE_INTEGER })).toThrow(RangeError);
    expect(() => new InMemoryCostStore({ retainDays: 400_000 })).toThrow(RangeError);
  });

  it("keeps counting spend at the largest retainDays it accepts", () => {
    const store = new InMemoryCostStore({ retainDays: 36_500 });
    store.recordSpend("acme", 50);
    store.recordSpend("acme", 50);

    expect(store.getDailySpendUsd("acme")).toBe(100);
  });

  it("does not store a spend dated before the retained days, however the caller's dates run", () => {
    const store = new InMemoryCostStore({ retainDays: 2 });
    store.recordSpend("acme", 3, new Date(Date.now() - 10 * DAY_MS));

    expect(store.getRecords()).toHaveLength(0);
    expect(store.getDailySpendUsd("acme", new Date(Date.now() - 10 * DAY_MS))).toBe(0);
  });
});
