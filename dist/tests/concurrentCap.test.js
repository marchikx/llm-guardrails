import { describe, expect, it } from "vitest";
import * as guardrails from "../src/index.js";
import { assertLlmAllowed, LlmNotAllowedError, recordLlmSpend } from "../src/assertLlmAllowed.js";
import { InMemoryCostStore } from "../src/costMeter.js";
import { priceLlmCall } from "../src/priceTable.js";
const MODEL = "gpt-4o-mini";
const ctx = { action: "agent-step", organizationId: "org-cap", skipRoiCheck: true };
const oneCallUsd = priceLlmCall(MODEL, 1000, 500).costUsd;
function tryAssert(options) {
    try {
        return assertLlmAllowed(MODEL, 1000, 500, ctx, options);
    }
    catch (err) {
        if (err instanceof LlmNotAllowedError)
            return err.reason;
        throw err;
    }
}
describe("daily hard cap under concurrent calls", () => {
    it("does not let calls started before any spend is recorded pass the cap together", () => {
        const store = new InMemoryCostStore();
        const options = { store, dailyHardCapUsd: oneCallUsd * 2.5 };
        // Five agent steps check the budget before any of them has finished and recorded its spend.
        const results = Array.from({ length: 5 }, () => tryAssert(options));
        expect(results.filter((r) => typeof r === "object")).toHaveLength(2);
        expect(results.filter((r) => r === "BUDGET_HARD_CAP_EXCEEDED")).toHaveLength(3);
    });
    it("counts a finished call once: actual spend replaces its reservation", () => {
        const store = new InMemoryCostStore();
        const options = { store, dailyHardCapUsd: oneCallUsd * 10 };
        const { correlationId } = assertLlmAllowed(MODEL, 1000, 500, ctx, options);
        recordLlmSpend(correlationId, ctx, MODEL, 1000, 500, options);
        expect(store.getDailySpendUsd("org-cap")).toBeCloseTo(oneCallUsd, 10);
        expect(store.getDailyCommittedUsd("org-cap")).toBeCloseTo(oneCallUsd, 10);
    });
    it("frees the reservation of a call that failed before spending anything", () => {
        const store = new InMemoryCostStore();
        const options = { store, dailyHardCapUsd: oneCallUsd * 1.5 };
        const { correlationId } = assertLlmAllowed(MODEL, 1000, 500, ctx, options);
        expect(tryAssert(options)).toBe("BUDGET_HARD_CAP_EXCEEDED");
        guardrails.cancelLlmReservation(correlationId, options);
        expect(typeof tryAssert(options)).toBe("object");
    });
});
