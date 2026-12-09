# llm-guardrails — stop unbounded LLM bills

[![CI](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml/badge.svg)](https://github.com/marchikx/llm-guardrails/actions/workflows/ci.yml)

**Audience:** anyone shipping agent/worker code that calls paid models.  
**What it does:** unknown models are denied; a daily hard cap fails closed, also under parallel calls; kill switch; PII/prompt sanitize helpers.

**Demo:** “Block an LLM call” on https://marchikx.github.io/ops-hq-demo/

```ts
import { assertLlmAllowed, InMemoryCostStore } from "llm-guardrails";

assertLlmAllowed("gpt-4o-mini", 100, 50, {
  action: "draft",
  organizationId: "acme",
  expectedRevenueUpliftUsd: 3,
}, { store: new InMemoryCostStore(), dailyHardCapUsd: 50 });
```

The check reserves the predicted cost. After the call, report what it really cost with `recordLlmSpend(correlationId, ...)`, or `cancelLlmReservation(correlationId)` if it failed before anything was billed.

```bash
npm run verify
```

Unknown model names return `UNKNOWN_MODEL` — no silent “assume expensive” pricing.

## Failure notes

Each note covers one failure on the spend path: how to reproduce it, the test, the fix, and what was left out.

- [Parallel calls overshoot the daily hard cap](docs/failure-notes/parallel-calls-overshoot-cap.md)

MIT · Hire: https://github.com/marchikx/marchikx/issues/new?template=hire.md
