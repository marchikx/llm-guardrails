import { afterEach, describe, expect, it, vi } from "vitest";
import { assertLlmAllowed, LlmNotAllowedError, recordLlmSpend } from "../src/assertLlmAllowed.js";
import { InMemoryCostStore } from "../src/costMeter.js";
import { priceLlmCall } from "../src/priceTable.js";
const MODEL = "gpt-4o-mini";
const ctx = { action: "agent-step", organizationId: "org-leak", skipRoiCheck: true };
const oneCallUsd = priceLlmCall(MODEL, 1000, 500).costUsd;
function allowed(options) {
    try {
        assertLlmAllowed(MODEL, 1000, 500, ctx, options);
        return true;
    }
    catch (err) {
        if (err instanceof LlmNotAllowedError)
            return false;
        throw err;
    }
}
afterEach(() => {
    vi.useRealTimers();
});
describe("reservations that are never settled", () => {
    it("stop holding the cap after their time to live (a crashed worker cannot block the day)", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
        const store = new InMemoryCostStore({ reservationTtlMs: 15 * 60 * 1000 });
        const options = { store, dailyHardCapUsd: oneCallUsd * 1.5 };
        expect(allowed(options)).toBe(true);
        expect(allowed(options)).toBe(false);
        vi.setSystemTime(new Date("2026-12-09T10:15:01Z"));
        expect(allowed(options)).toBe(true);
    });
    it("tells the caller when recordLlmSpend gets an id it never issued", () => {
        const store = new InMemoryCostStore();
        const options = { store, dailyHardCapUsd: oneCallUsd * 10 };
        const { correlationId } = assertLlmAllowed(MODEL, 1000, 500, ctx, options);
        expect(recordLlmSpend("made-up-id", ctx, MODEL, 1000, 500, options)).toBe(false);
        expect(recordLlmSpend(correlationId, ctx, MODEL, 1000, 500, options)).toBe(true);
    });
});
