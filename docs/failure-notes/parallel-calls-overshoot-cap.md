# Parallel calls overshoot the daily hard cap

## What breaks

`assertLlmAllowed` compared today's recorded spend with the cap, and spend was recorded only after the model call finished. An agent that fans out ten steps runs ten checks before any step finishes. Every check sees the same spend, every check passes, and the day ends well over the "hard" cap.

## How to reproduce

`tests/concurrentCap.test.ts`. The cap is 2.5 times the price of one call. Five calls are checked before any spend is recorded. Before the fix all five passed; the test expects two to pass and three to get `BUDGET_HARD_CAP_EXCEEDED`.

## Why this fix

The gate reserves the predicted cost of each call it lets through, and the cap is checked against recorded spend plus open reservations. Check and reserve happen in one synchronous step, so in one Node process no other call can run between them. `recordLlmSpend` replaces the reservation with the actual cost; `cancelLlmReservation` frees it for a call that failed before it was billed. A reservation that is never settled expires after 15 minutes (`reservationTtlMs`), so a crashed worker cannot block the rest of the day (`tests/reservationLeak.test.ts`).

Behaviour change: `recordLlmSpend` used to ignore its id. It now returns `false` when the id has no open reservation, so a wrong id is visible to the caller.

## Out of scope

- Several processes sharing one budget. `InMemoryCostStore` is per process; a shared store needs an atomic check-and-reserve, for example one SQL `UPDATE ... WHERE spent + reserved + cost <= cap`.
- A call that runs longer than the reservation TTL stops being counted before it settles.
- Calls that bill more than predicted: the actual cost is recorded, but the cap was checked against the prediction.
