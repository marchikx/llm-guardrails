import { randomUUID } from "node:crypto";

/** How long a reservation holds the cap if the call is never settled or cancelled (crashed worker, lost id). */
export const DEFAULT_RESERVATION_TTL_MS = 15 * 60 * 1000;

/** Days of spend totals and records the in-memory store keeps: today and yesterday. */
export const DEFAULT_RETAIN_DAYS = 2;
/** Most spend records `getRecords()` holds before the oldest are dropped. */
export const DEFAULT_MAX_RECORDS = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export type CostStoreOptions = {
  reservationTtlMs?: number;
  /**
   * UTC days of spend kept, counted back from the newest day seen. The hard cap only reads today's
   * total, so older days are audit data. Default 2. `Infinity` keeps everything (memory grows).
   */
  retainDays?: number;
  /** Most records `getRecords()` holds; the oldest go first. Default 10 000. `Infinity` keeps everything. */
  maxRecords?: number;
};

function utcDayKey(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`;
}

function assertRetention(name: string, value: number, min: number): void {
  if (value === Number.POSITIVE_INFINITY) return;
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}, or Infinity`);
  }
}

export type SpendRecord = {
  organizationId: string;
  costUsd: number;
  recordedAt: Date;
  dayKey: string;
};

export class InMemoryCostStore {
  /** day key -> organization -> USD. Whole days are dropped once they fall out of the retention. */
  private readonly spendByDay = new Map<string, Map<string, number>>();
  private readonly killSwitchByOrg = new Map<string, boolean>();
  private globalKillSwitch = false;
  private readonly records: SpendRecord[] = [];
  /** Predicted cost of calls that passed the gate but have not reported actual spend yet. */
  private readonly reservations = new Map<
    string,
    { organizationId: string; dayKey: string; costUsd: number; expiresAt: number }
  >();
  private readonly reservationTtlMs: number;
  private readonly retainDays: number;
  private readonly maxRecords: number;
  /** Newest `at` seen by `recordSpend`; retention counts back from it, so a replayed clock stays deterministic. */
  private newestAtMs = Number.NEGATIVE_INFINITY;
  /** Day keys sort as text; anything below this one is outside the retention. */
  private cutoffDayKey = "";

  constructor(options: CostStoreOptions = {}) {
    this.reservationTtlMs = options.reservationTtlMs ?? DEFAULT_RESERVATION_TTL_MS;
    this.retainDays = options.retainDays ?? DEFAULT_RETAIN_DAYS;
    this.maxRecords = options.maxRecords ?? DEFAULT_MAX_RECORDS;
    assertRetention("retainDays", this.retainDays, 1);
    assertRetention("maxRecords", this.maxRecords, 0);
  }

  recordSpend(organizationId: string, costUsd: number, at = new Date()): void {
    if (!Number.isFinite(costUsd) || costUsd < 0) {
      throw new Error("costUsd must be a finite, non-negative number");
    }
    const dayKey = utcDayKey(at);
    this.advanceRetention(at);
    if (dayKey < this.cutoffDayKey) {
      // Older than the retained days: it cannot touch today's cap, and keeping it would only grow memory.
      return;
    }
    const byOrg = this.spendByDay.get(dayKey) ?? new Map<string, number>();
    byOrg.set(organizationId, (byOrg.get(organizationId) ?? 0) + costUsd);
    this.spendByDay.set(dayKey, byOrg);
    this.records.push({ organizationId, costUsd, recordedAt: at, dayKey });
    if (this.records.length > this.maxRecords) {
      this.records.splice(0, this.records.length - this.maxRecords);
    }
  }

  getDailySpendUsd(organizationId: string, at = new Date()): number {
    return this.spendByDay.get(utcDayKey(at))?.get(organizationId) ?? 0;
  }

  /** Holds `costUsd` against today's cap until the call settles or is cancelled. */
  reserve(reservationId: string, organizationId: string, costUsd: number, at = new Date()): void {
    if (!Number.isFinite(costUsd) || costUsd < 0) {
      throw new Error("costUsd must be a finite, non-negative number");
    }
    this.reservations.set(reservationId, {
      organizationId,
      dayKey: utcDayKey(at),
      costUsd,
      expiresAt: at.getTime() + this.reservationTtlMs,
    });
  }

  /** Drops a reservation; returns false if it was unknown or already released. */
  releaseReservation(reservationId: string): boolean {
    return this.reservations.delete(reservationId);
  }

  /** Recorded spend plus open reservations: what the hard cap is checked against. */
  getDailyCommittedUsd(organizationId: string, at = new Date()): number {
    const dayKey = utcDayKey(at);
    let reserved = 0;
    for (const [id, r] of this.reservations) {
      if (r.expiresAt <= at.getTime()) {
        this.reservations.delete(id);
        continue;
      }
      if (r.organizationId === organizationId && r.dayKey === dayKey) {
        reserved += r.costUsd;
      }
    }
    return this.getDailySpendUsd(organizationId, at) + reserved;
  }

  setKillSwitch(on: boolean, organizationId?: string): void {
    if (organizationId) {
      this.killSwitchByOrg.set(organizationId, on);
      return;
    }
    this.globalKillSwitch = on;
  }

  getKillSwitch(organizationId?: string): boolean {
    if (organizationId && this.killSwitchByOrg.get(organizationId)) {
      return true;
    }
    return this.globalKillSwitch;
  }

  getRecords(): readonly SpendRecord[] {
    return this.records;
  }

  /** Moves the retention forward when a newer UTC day shows up, and drops what fell out of it. */
  private advanceRetention(at: Date): void {
    const atMs = at.getTime();
    if (atMs <= this.newestAtMs) return;
    const previousNewestDay = this.newestAtMs === Number.NEGATIVE_INFINITY ? "" : utcDayKey(new Date(this.newestAtMs));
    this.newestAtMs = atMs;
    if (utcDayKey(at) === previousNewestDay || this.retainDays === Number.POSITIVE_INFINITY) return;

    const newestDayStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
    this.cutoffDayKey = utcDayKey(new Date(newestDayStart - (this.retainDays - 1) * DAY_MS));
    for (const dayKey of this.spendByDay.keys()) {
      if (dayKey < this.cutoffDayKey) this.spendByDay.delete(dayKey);
    }
    let kept = 0;
    for (const record of this.records) {
      if (record.dayKey >= this.cutoffDayKey) this.records[kept++] = record;
    }
    this.records.length = kept;
  }

  clear(): void {
    this.newestAtMs = Number.NEGATIVE_INFINITY;
    this.cutoffDayKey = "";
    this.spendByDay.clear();
    this.killSwitchByOrg.clear();
    this.globalKillSwitch = false;
    this.records.length = 0;
    this.reservations.clear();
  }
}

/** Shared default store for single-process gateways. */
export const defaultCostStore = new InMemoryCostStore();

export function makeCorrelationId(action: string): string {
  const slug = action.replace(/[^a-z0-9]+/gi, "-").slice(0, 32);
  return `corr_${slug}_${randomUUID()}`;
}
