import { randomUUID } from "node:crypto";
/** How long a reservation holds the cap if the call is never settled or cancelled (crashed worker, lost id). */
export const DEFAULT_RESERVATION_TTL_MS = 15 * 60 * 1000;
function utcDayKey(now = new Date()) {
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`;
}
export class InMemoryCostStore {
    spendByOrgDay = new Map();
    killSwitchByOrg = new Map();
    globalKillSwitch = false;
    records = [];
    /** Predicted cost of calls that passed the gate but have not reported actual spend yet. */
    reservations = new Map();
    reservationTtlMs;
    constructor(options = {}) {
        this.reservationTtlMs = options.reservationTtlMs ?? DEFAULT_RESERVATION_TTL_MS;
    }
    recordSpend(organizationId, costUsd, at = new Date()) {
        if (costUsd < 0) {
            throw new Error("costUsd must be non-negative");
        }
        const dayKey = utcDayKey(at);
        const mapKey = `${organizationId}:${dayKey}`;
        const prev = this.spendByOrgDay.get(mapKey) ?? 0;
        this.spendByOrgDay.set(mapKey, prev + costUsd);
        this.records.push({ organizationId, costUsd, recordedAt: at, dayKey });
    }
    getDailySpendUsd(organizationId, at = new Date()) {
        const dayKey = utcDayKey(at);
        return this.spendByOrgDay.get(`${organizationId}:${dayKey}`) ?? 0;
    }
    /** Holds `costUsd` against today's cap until the call settles or is cancelled. */
    reserve(reservationId, organizationId, costUsd, at = new Date()) {
        if (costUsd < 0) {
            throw new Error("costUsd must be non-negative");
        }
        this.reservations.set(reservationId, {
            organizationId,
            dayKey: utcDayKey(at),
            costUsd,
            expiresAt: at.getTime() + this.reservationTtlMs,
        });
    }
    /** Drops a reservation; returns false if it was unknown or already released. */
    releaseReservation(reservationId) {
        return this.reservations.delete(reservationId);
    }
    /** Recorded spend plus open reservations: what the hard cap is checked against. */
    getDailyCommittedUsd(organizationId, at = new Date()) {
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
    setKillSwitch(on, organizationId) {
        if (organizationId) {
            this.killSwitchByOrg.set(organizationId, on);
            return;
        }
        this.globalKillSwitch = on;
    }
    getKillSwitch(organizationId) {
        if (organizationId && this.killSwitchByOrg.get(organizationId)) {
            return true;
        }
        return this.globalKillSwitch;
    }
    getRecords() {
        return this.records;
    }
    clear() {
        this.spendByOrgDay.clear();
        this.killSwitchByOrg.clear();
        this.globalKillSwitch = false;
        this.records.length = 0;
        this.reservations.clear();
    }
}
/** Shared default store for single-process gateways. */
export const defaultCostStore = new InMemoryCostStore();
export function makeCorrelationId(action) {
    const slug = action.replace(/[^a-z0-9]+/gi, "-").slice(0, 32);
    return `corr_${slug}_${randomUUID()}`;
}
