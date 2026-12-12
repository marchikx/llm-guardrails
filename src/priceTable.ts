export type CostTier = "TIER_0" | "TIER_1" | "TIER_2" | "TIER_3" | "TIER_4";

export interface ModelPrice {
  inputPer1k: number;
  outputPer1k: number;
  tier: CostTier;
  canonical: string;
}

/**
 * Example prices in USD per 1k tokens, kept only so the package works out of the box.
 * They are not updated with vendor price changes: pass your own table as `prices`.
 */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-3-haiku": {
    inputPer1k: 0.00025,
    outputPer1k: 0.00125,
    tier: "TIER_2",
    canonical: "claude-3-haiku",
  },
  "gpt-4o-mini": {
    inputPer1k: 0.00015,
    outputPer1k: 0.0006,
    tier: "TIER_2",
    canonical: "gpt-4o-mini",
  },
  "claude-3-5-sonnet": {
    inputPer1k: 0.003,
    outputPer1k: 0.015,
    tier: "TIER_3",
    canonical: "claude-3-5-sonnet",
  },
  "gpt-4o": {
    inputPer1k: 0.0025,
    outputPer1k: 0.01,
    tier: "TIER_3",
    canonical: "gpt-4o",
  },
  "claude-opus-4-7": {
    inputPer1k: 0.015,
    outputPer1k: 0.075,
    tier: "TIER_4",
    canonical: "claude-opus-4-7",
  },
  "claude-opus": {
    inputPer1k: 0.015,
    outputPer1k: 0.075,
    tier: "TIER_4",
    canonical: "claude-opus-4-7",
  },
  "openrouter/free": {
    inputPer1k: 0,
    outputPer1k: 0,
    tier: "TIER_0",
    canonical: "openrouter-free",
  },
};

export const MIN_ROI_RATIO_BY_TIER: Record<CostTier, number> = {
  TIER_0: 0,
  TIER_1: 1,
  TIER_2: 3,
  TIER_3: 5,
  TIER_4: 10,
};

export const DAILY_HARD_CAP_USD = 50;

export class InvalidUsageError extends Error {
  constructor(model: string, promptTokens: number, completionTokens: number) {
    super(`Token counts must be finite and non-negative (model ${model}: ${promptTokens}/${completionTokens})`);
    this.name = "InvalidUsageError";
  }
}

export function priceLlmCall(
  model: string,
  promptTokens: number,
  completionTokens: number,
  prices: Readonly<Record<string, ModelPrice>> = MODEL_PRICES,
): { costUsd: number; tier: CostTier; canonical: string } {
  const price = Object.hasOwn(prices, model) ? prices[model] : undefined;
  if (!price) {
    throw new Error(`Unknown LLM model pricing: ${model || "<empty>"} — fail-closed (no silent default)`);
  }
  const costUsd =
    (promptTokens / 1000) * price.inputPer1k +
    (completionTokens / 1000) * price.outputPer1k;
  // NaN compares false with everything, so one NaN in the committed total would open the cap for good.
  const badCount = (n: number) => !Number.isFinite(n) || n < 0;
  if (badCount(promptTokens) || badCount(completionTokens) || !Number.isFinite(costUsd) || costUsd < 0) {
    throw new InvalidUsageError(model, promptTokens, completionTokens);
  }
  return { costUsd, tier: price.tier, canonical: price.canonical };
}
