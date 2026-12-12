# llm-guardrails — stop unbounded LLM bills

[![CI](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml/badge.svg)](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml)

**Audience:** anyone shipping agent/worker code that calls paid models.  
**What it does:** unknown models are denied; a daily hard cap fails closed, also under parallel calls; kill switch; PII/prompt sanitize helpers.

**See it:** “Block an LLM call” on https://marchikx.github.io/ops-hq-demo/

```ts
import { assertLlmAllowed, InMemoryCostStore } from "llm-guardrails";

assertLlmAllowed("gpt-4o-mini", 100, 50, {
  action: "draft",
  organizationId: "acme",
  expectedRevenueUpliftUsd: 3,
}, { store: new InMemoryCostStore(), dailyHardCapUsd: 50 });
```

The check reserves the predicted cost. After the call, report what it really cost with `recordLlmSpend(correlationId, ...)`, or `cancelLlmReservation(correlationId)` if it failed before anything was billed.

Reservations are held in the memory of the process that made them, so the cap holds exactly within one process. There is no store interface yet (`store` takes an `InMemoryCostStore`); running several processes would need one with an atomic check-and-reserve.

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
