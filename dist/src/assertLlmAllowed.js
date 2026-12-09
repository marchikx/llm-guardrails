import { gateCall } from "./costGate.js";
import { defaultCostStore, makeCorrelationId } from "./costMeter.js";
import { priceLlmCall } from "./priceTable.js";
function resolveOrgId(ctx) {
    return ctx?.organizationId?.trim() || "default-org";
}
export class LlmNotAllowedError extends Error {
    reason;
    constructor(reason) {
        super(`LLM call blocked: ${reason}`);
        this.name = "LlmNotAllowedError";
        this.reason = reason;
    }
}
export function assertLlmAllowed(model, promptTokens, completionTokens, ctx, options = {}) {
    const organizationId = resolveOrgId(ctx);
    const input = {
        organizationId,
        action: ctx.action,
        model,
        promptTokens,
        completionTokens,
        expectedRevenueUpliftUsd: ctx.expectedRevenueUpliftUsd ?? 0,
        skipRoiCheck: ctx.skipRoiCheck,
    };
    const store = options.store ?? defaultCostStore;
    const gate = gateCall(input, { ...options, store });
    if (!gate.ok) {
        throw new LlmNotAllowedError(gate.reason ?? "unknown");
    }
    const correlationId = makeCorrelationId(ctx.action);
    // Check and reserve run in the same synchronous step, so no other call can slip in between.
    store.reserve(correlationId, organizationId, gate.predictedCostUsd);
    return { correlationId };
}
/**
 * Settles a call: its reservation is replaced by the actual cost. Returns false when the id has no
 * open reservation (never issued, already settled, or expired); the spend is still recorded.
 */
export function recordLlmSpend(correlationId, ctx, model, promptTokens, completionTokens, options = {}) {
    const store = options.store ?? defaultCostStore;
    const priced = priceLlmCall(model, promptTokens, completionTokens);
    const settled = store.releaseReservation(correlationId);
    store.recordSpend(resolveOrgId(ctx), priced.costUsd);
    return settled;
}
/** For a call that failed before the provider billed anything: frees its share of the cap. */
export function cancelLlmReservation(correlationId, options = {}) {
    const store = options.store ?? defaultCostStore;
    store.releaseReservation(correlationId);
}
