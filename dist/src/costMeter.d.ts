/** How long a reservation holds the cap if the call is never settled or cancelled (crashed worker, lost id). */
export declare const DEFAULT_RESERVATION_TTL_MS: number;
export type CostStoreOptions = {
    reservationTtlMs?: number;
};
export type SpendRecord = {
    organizationId: string;
    costUsd: number;
    recordedAt: Date;
    dayKey: string;
};
export declare class InMemoryCostStore {
    private readonly spendByOrgDay;
    private readonly killSwitchByOrg;
    private globalKillSwitch;
    private readonly records;
    /** Predicted cost of calls that passed the gate but have not reported actual spend yet. */
    private readonly reservations;
    private readonly reservationTtlMs;
    constructor(options?: CostStoreOptions);
    recordSpend(organizationId: string, costUsd: number, at?: Date): void;
    getDailySpendUsd(organizationId: string, at?: Date): number;
    /** Holds `costUsd` against today's cap until the call settles or is cancelled. */
    reserve(reservationId: string, organizationId: string, costUsd: number, at?: Date): void;
    /** Drops a reservation; returns false if it was unknown or already released. */
    releaseReservation(reservationId: string): boolean;
    /** Recorded spend plus open reservations: what the hard cap is checked against. */
    getDailyCommittedUsd(organizationId: string, at?: Date): number;
    setKillSwitch(on: boolean, organizationId?: string): void;
    getKillSwitch(organizationId?: string): boolean;
    getRecords(): readonly SpendRecord[];
    clear(): void;
}
/** Shared default store for single-process gateways. */
export declare const defaultCostStore: InMemoryCostStore;
export declare function makeCorrelationId(action: string): string;
