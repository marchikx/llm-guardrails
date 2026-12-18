import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_RECORDS,
  DEFAULT_RETAIN_DAYS,
  InMemoryCostStore,
} from "../src/costMeter.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_ZERO = Date.UTC(2026, 11, 1);

/**
 * `perDay` spends on each of `days` consecutive UTC days, spread over a few organisations. The wall
 * clock follows each spend, as it would in a process that runs for those days.
 */
function spendOverDays(store: InMemoryCostStore, days: number, perDay: number, costUsd: number): void {
  for (let day = 0; day < days; day += 1) {
    for (let i = 0; i < perDay; i += 1) {
      const at = new Date(DAY_ZERO + day * DAY_MS + (i % 86_000) * 1000);
      vi.setSystemTime(at);
      store.recordSpend(`org-${i % 3}`, costUsd, at);
    }
  }
}

describe("InMemoryCostStore memory", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(DAY_ZERO));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Reproduces the review finding: `records` only ever grew, so a long-running gateway kept every
  // spend since it started. 30 000 spends over ten days must not all stay in memory.
  it("does not keep every spend of a long-running process", () => {
    const store = new InMemoryCostStore();

    spendOverDays(store, 10, 3_000, 0.01);

    expect(store.getRecords().length).toBeLessThanOrEqual(DEFAULT_MAX_RECORDS);
    expect(store.getRecords().length).toBeLessThan(30_000);
  });

  it("keeps only the records of the retained days, newest last", () => {
    const store = new InMemoryCostStore();
    spendOverDays(store, 10, 500, 0.01);

    const days = new Set(store.getRecords().map((r) => r.dayKey));

    expect(DEFAULT_RETAIN_DAYS).toBe(2);
    expect(days).toEqual(new Set(["2026-12-09", "2026-12-10"]));
    const times = store.getRecords().map((r) => r.recordedAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("keeps the daily totals the hard cap reads exactly as before for today and yesterday", () => {
    const store = new InMemoryCostStore();
    spendOverDays(store, 10, 3_000, 0.01);
    const today = new Date(DAY_ZERO + 9 * DAY_MS + 12 * 60 * 60 * 1000);
    const yesterday = new Date(today.getTime() - DAY_MS);

    // org-0 got 1000 of each day's 3000 spends.
    expect(store.getDailySpendUsd("org-0", today)).toBeCloseTo(10, 6);
    expect(store.getDailyCommittedUsd("org-0", today)).toBeCloseTo(10, 6);
    expect(store.getDailySpendUsd("org-0", yesterday)).toBeCloseTo(10, 6);
  });

  it("drops the totals of days past the retention, so the per-day map stays small", () => {
    const store = new InMemoryCostStore();
    spendOverDays(store, 10, 100, 0.01);

    const longAgo = new Date(DAY_ZERO + 2 * DAY_MS + 12 * 60 * 60 * 1000);
    expect(store.getDailySpendUsd("org-0", longAgo)).toBe(0);
  });

  it("honours retainDays and maxRecords", () => {
    const store = new InMemoryCostStore({ retainDays: 1, maxRecords: 50 });
    spendOverDays(store, 3, 200, 0.01);

    expect(store.getRecords()).toHaveLength(50);
    expect(new Set(store.getRecords().map((r) => r.dayKey))).toEqual(new Set(["2026-12-03"]));
    expect(store.getDailySpendUsd("org-0", new Date(DAY_ZERO + 1 * DAY_MS + 3_600_000))).toBe(0);
  });

  it("keeps everything when asked to, for the old behaviour", () => {
    const store = new InMemoryCostStore({ retainDays: Infinity, maxRecords: Infinity });
    spendOverDays(store, 5, 100, 0.01);

    expect(store.getRecords()).toHaveLength(500);
    expect(store.getDailySpendUsd("org-0", new Date(DAY_ZERO + 12 * 60 * 60 * 1000))).toBeGreaterThan(0);
  });

  it("refuses retention settings that would make the store forget today", () => {
    expect(() => new InMemoryCostStore({ retainDays: 0 })).toThrow();
    expect(() => new InMemoryCostStore({ retainDays: 1.5 })).toThrow();
    expect(() => new InMemoryCostStore({ maxRecords: -1 })).toThrow();
  });

  it("clear() resets the retention clock too", () => {
    const store = new InMemoryCostStore();
    vi.setSystemTime(new Date(DAY_ZERO + 30 * DAY_MS));
    store.recordSpend("acme", 1);
    store.clear();

    vi.setSystemTime(new Date(DAY_ZERO));
    store.recordSpend("acme", 2, new Date(DAY_ZERO));

    expect(store.getDailySpendUsd("acme", new Date(DAY_ZERO))).toBe(2);
    expect(store.getRecords()).toHaveLength(1);
  });
});
