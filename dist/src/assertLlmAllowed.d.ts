import { type GateCallOptions } from "./costGate.js";
import { type InMemoryCostStore } from "./costMeter.js";
export type LlmGateContext = {
    organizationId?: string;
    action: string;
    expectedRevenueUpliftUsd?: number;
    skipRoiCheck?: boolean;
};
export type AssertLlmOptions = GateCallOptions & {
    store?: InMemoryCostStore;
};
export declare class LlmNotAllowedError extends Error {
    readonly reason: string;
    constructor(reason: string);
}
export declare function assertLlmAllowed(model: string, promptTokens: number, completionTokens: number, ctx: LlmGateContext, options?: AssertLlmOptions): {
    correlationId: string;
};
/**
 * Settles a call: its reservation is replaced by the actual cost. Returns false when the id has no
 * open reservation (never issued, already settled, or expired); the spend is still recorded.
 */
export declare function recordLlmSpend(correlationId: string, ctx: LlmGateContext, model: string, promptTokens: number, completionTokens: number, options?: AssertLlmOptions): boolean;
/** For a call that failed before the provider billed anything: frees its share of the cap. */
export declare function cancelLlmReservation(correlationId: string, options?: AssertLlmOptions): void;
