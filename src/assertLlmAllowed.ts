import { gateCall, type CostGateInput, type GateCallOptions } from "./costGate.js";
import { defaultCostStore, makeCorrelationId, type InMemoryCostStore } from "./costMeter.js";
import { priceLlmCall } from "./priceTable.js";

export type LlmGateContext = {
  organizationId?: string;
  action: string;
  expectedRevenueUpliftUsd?: number;
  skipRoiCheck?: boolean;
};

export type AssertLlmOptions = GateCallOptions & {
  store?: InMemoryCostStore;
};

function resolveOrgId(ctx?: LlmGateContext): string {
  return ctx?.organizationId?.trim() || "default-org";
}

export class LlmNotAllowedError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`LLM call blocked: ${reason}`);
    this.name = "LlmNotAllowedError";
    this.reason = reason;
  }
}

export function assertLlmAllowed(
  model: string,
  promptTokens: number,
  completionTokens: number,
  ctx: LlmGateContext,
  options: AssertLlmOptions = {},
): { correlationId: string } {
  const organizationId = resolveOrgId(ctx);
  const input: CostGateInput = {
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
export function recordLlmSpend(
  correlationId: string,
  ctx: LlmGateContext,
  model: string,
  promptTokens: number,
  completionTokens: number,
  options: AssertLlmOptions = {},
): boolean {
  const store = options.store ?? defaultCostStore;
  const priced = priceLlmCall(model, promptTokens, completionTokens, options.prices);
  const settled = store.releaseReservation(correlationId);
  store.recordSpend(resolveOrgId(ctx), priced.costUsd);
  return settled;
}

/** For a call that failed before the provider billed anything: frees its share of the cap. */
export function cancelLlmReservation(correlationId: string, options: AssertLlmOptions = {}): void {
  const store = options.store ?? defaultCostStore;
  store.releaseReservation(correlationId);
}
