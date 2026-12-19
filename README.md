# llm-guardrails — stop unbounded LLM bills

[![CI](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml/badge.svg)](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@xmarchik/llm-guardrails.svg)](https://www.npmjs.com/package/@xmarchik/llm-guardrails)

```bash
npm install @xmarchik/llm-guardrails
```

**Audience:** anyone shipping agent/worker code that calls paid models.  
**What it does:** unknown models are denied; a daily hard cap fails closed, also under parallel calls; kill switch; PII/prompt sanitize helpers.

**Package name:** `@xmarchik/llm-guardrails`. The unscoped name `llm-guardrails` on npm belongs to an unrelated project, so this one is published under the owner's scope.

**See it:** “Block an LLM call” on https://marchikx.github.io/ops-hq-demo/

```ts
import { assertLlmAllowed, InMemoryCostStore } from "@xmarchik/llm-guardrails";

assertLlmAllowed("gpt-4o-mini", 100, 50, {
  action: "draft",
  organizationId: "acme",
  expectedRevenueUpliftUsd: 3,
}, { store: new InMemoryCostStore(), dailyHardCapUsd: 50 });
```

The check reserves the predicted cost. After the call, report what it really cost with `recordLlmSpend(correlationId, ...)`, or `cancelLlmReservation(correlationId)` if it failed before anything was billed.

Reservations are held in the memory of the process that made them, so the cap holds exactly within one process.

## Memory use

`InMemoryCostStore` keeps two things: the totals per organization and UTC day that the hard cap reads, and a list of single spends for audit (`getRecords()`). Both are bounded, so a gateway that runs for months does not grow:

- Totals and records of the last `retainDays` UTC days stay (default 2: today and yesterday; the largest accepted value is 36 500, or `Infinity`), counted back from today on the wall clock, the clock the cap reads "today" from. Older days are dropped when the clock enters a new day. A spend dated before the retained days is not stored. A spend dated in the future never moves the retention, so it cannot erase today's totals.
- `getRecords()` holds at most `maxRecords` entries (default 10 000); the oldest go first.
- The cap only ever reads today's total, so limits behave exactly as before. If you need a durable audit trail, write each spend to your own log.

```ts
new InMemoryCostStore({ retainDays: 7, maxRecords: 50_000 });
new InMemoryCostStore({ retainDays: Infinity, maxRecords: Infinity }); // the old, unbounded behaviour
```

`tests/costMeterGrowth.test.ts` spends 30 000 times over ten days and checks the size and the totals.

## Not covered: several processes

Each process has its own store, so N replicas can together spend up to N times the cap. Until that is solved, run one process per cap, or give each replica its share (`dailyHardCapUsd` divided by the number of replicas).

A shared store is left out on purpose. `gateCall` and `assertLlmAllowed` are synchronous, and check-and-reserve is atomic only because they run in one synchronous step. A Postgres or Redis store would need an async API with one atomic "reserve if within the cap" operation, for example a single `UPDATE … WHERE spent + reserved + $cost <= $cap RETURNING`. That changes the signatures of the functions above, so it is a separate, breaking change and not part of this release.

```bash
npm ci
npm run verify          # typecheck, then tests (`make verify` runs the same)
```

Unknown model names return `UNKNOWN_MODEL` — no silent “assume expensive” pricing. Token counts that are negative, `NaN` or infinite return `INVALID_TOKEN_COUNT`, so a bad estimate cannot poison the running total and open the cap.

## Prices

`MODEL_PRICES` is an example table (USD per 1k tokens) so the package runs out of the box; it does not follow vendor price changes. Pass the prices you actually pay, and use the same table when you settle:

```ts
const prices = {
  "my-model": { inputPer1k: 0.001, outputPer1k: 0.004, tier: "TIER_2", canonical: "my-model" },
};
const { correlationId } = assertLlmAllowed("my-model", 800, 200, ctx, { store, prices });
recordLlmSpend(correlationId, ctx, "my-model", usage.input, usage.output, { store, prices });
```

The table you pass replaces the bundled one, so a model you did not list is denied.

## What the prompt sanitizer is not

`sanitizePromptInjection` masks a short list of known phrases and control characters. A reworded or translated instruction gets through, so it does not stop prompt injection; use it to keep logs and prompts tidy, and rely on keeping untrusted text out of the system prompt and out of reach of tools. `redactPII` is pattern-based too and will miss formats it has no pattern for.

## Failure notes

Each note covers one failure on the spend path: how to reproduce it, the test, the fix, and what was left out.

- [Parallel calls overshoot the daily hard cap](docs/failure-notes/parallel-calls-overshoot-cap.md)

MIT — see [LICENSE](LICENSE).
