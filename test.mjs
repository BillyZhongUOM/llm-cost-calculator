/*
 * TokenTally engine verification — run with: node test.mjs
 * Prices here are small fixed fixtures with hand-computed reference values, so the maths is
 * checked independently of the real pricing.js table (which changes as providers change).
 */
import {
  estimateTokens,
  callCost,
  aggregateCalls,
  blendedCall,
  multiTurnCalls,
  compute,
  compareModels,
} from "./engine.js";
import { MODELS, byId, DEFAULT_MODEL_ID, DEFAULT_COMPARE_IDS, PROVIDERS } from "./pricing.js";

// Fixtures (USD per 1e6 tokens)
const SONNET = { inputPerM: 3, outputPerM: 15, cacheReadPerM: 0.3, cacheWritePerM: 3.75, batchDiscount: 0.5 };
const HAIKU = { inputPerM: 1, outputPerM: 5, cacheReadPerM: 0.1, cacheWritePerM: 1.25, batchDiscount: 0.5 };
const NOCACHE = { inputPerM: 3, outputPerM: 15, cacheReadPerM: null, cacheWritePerM: null, batchDiscount: 0 };
const NOCACHE_BATCH = { inputPerM: 3, outputPerM: 15, cacheReadPerM: null, cacheWritePerM: null, batchDiscount: 0.5 };

let pass = 0;
let fail = 0;
function approx(name, got, want, tol = 1e-6) {
  const ok = Math.abs(got - want) <= tol;
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}: ${got}${ok ? "" : ` (want ${want} ±${tol})`}`);
}
function eq(name, got, want) {
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}: ${got}${ok ? "" : ` (want ${want})`}`);
}
function ok(name, cond) {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}`);
}

console.log("\n— Token estimation —");
eq("empty string is 0", estimateTokens(""), 0);
eq("'The quick brown fox' ~ 6", estimateTokens("The quick brown fox"), 6);
ok("longer text scales up", estimateTokens("a ".repeat(500)) > 200);

console.log("\n— callCost: single call —");
approx("plain 1000 in / 500 out (Sonnet)", callCost({ input: 1000, output: 500 }, SONNET).usd, 0.0105);
approx("Haiku is cheaper for the same call", callCost({ input: 1000, output: 500 }, HAIKU).usd, 0.0035);
// explicit cache split: 1000 in (800 read, 0 write, 200 fresh) + 500 out
approx("explicit cache read split", callCost({ input: 1000, output: 500, cacheRead: 800 }, SONNET).usd, 0.00834);
// batch halves input+output
approx("batch 50% off input+output", callCost({ input: 1000, output: 500 }, SONNET, { batch: true }).usd, 0.00525);
// caching-unsupported model: a cache split must collapse to the plain input cost (no over-charge)
approx(
  "uncacheable model folds cache split to input price",
  callCost({ input: 1000, output: 0, cacheRead: 800 }, NOCACHE).usd,
  0.003
);
// regression: uncacheable + batch must discount the fallback read/write (else over-charge)
approx(
  "uncacheable + batch discounts the input-priced fallback",
  callCost({ input: 1000, output: 0, cacheRead: 800 }, NOCACHE_BATCH, { batch: true }).usd,
  0.0015
);
approx("conservation: parts sum to usd", (() => {
  const c = callCost({ input: 1000, output: 500, cacheRead: 800, cacheWrite: 0 }, SONNET);
  return c.parts.input + c.parts.output + c.parts.cacheRead + c.parts.cacheWrite;
})(), callCost({ input: 1000, output: 500, cacheRead: 800 }, SONNET).usd, 1e-9);

console.log("\n— blendedCall: amortised prefix caching —");
const bc = blendedCall({ fresh: 500, prefix: 1500, output: 200, hitRate: 0.9, caching: true });
approx("blended input = fresh + prefix", bc.input, 2000);
approx("cacheRead = prefix × hitRate", bc.cacheRead, 1350);
approx("cacheWrite = prefix × (1-hitRate)", bc.cacheWrite, 150);
approx("blended call cost (Sonnet)", callCost(bc, SONNET).usd, 0.0054675);
ok(
  "caching beats no-caching on the same workload",
  callCost(bc, SONNET).usd < callCost({ input: 2000, output: 200 }, SONNET).usd
);
ok("no caching → plain {input,output}", blendedCall({ fresh: 500, prefix: 1500, output: 200 }).cacheRead === undefined);

console.log("\n— multiTurnCalls: context growth —");
const noCacheCalls = multiTurnCalls({ systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 2 });
approx("turn 0 prompt = system + user", noCacheCalls[0].input, 1100);
approx("turn 1 prompt grew by prior user+assistant", noCacheCalls[1].input, 1500);
ok("prompt strictly grows each turn", noCacheCalls[1].input > noCacheCalls[0].input);
approx("2-turn no-cache total", aggregateCalls(noCacheCalls, SONNET).usd, 0.0168);
const cacheCalls = multiTurnCalls({ systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 2, caching: true });
approx("2-turn cached total", aggregateCalls(cacheCalls, SONNET).usd, 0.01515);
ok("caching cheaper at 2 turns", aggregateCalls(cacheCalls, SONNET).usd < aggregateCalls(noCacheCalls, SONNET).usd);
// super-linear growth: 10-turn total >> 10 × first-turn cost
const ten = multiTurnCalls({ systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 10 });
const tenTotal = aggregateCalls(ten, SONNET).usd;
const firstTurn = callCost(ten[0], SONNET).usd;
ok("10-turn cost is super-linear (> 10× first turn)", tenTotal > 10 * firstTurn);
const tenCached = aggregateCalls(multiTurnCalls({ systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 10, caching: true }), SONNET).usd;
ok("caching saves more as turns grow", tenCached < tenTotal * 0.85);

console.log("\n— compute(): scenarios + monthly projection —");
const simple = compute({ scenario: "simple", volume: 1000, simple: { inputTokens: 1000, outputTokens: 500 } }, SONNET);
approx("simple per-call", simple.perUnit.usd, 0.0105);
approx("simple monthly = per-call × volume", simple.monthly.usd, 10.5);
approx("annual = monthly × 12", simple.annual, 126);
ok("daily is monthly / ~30.4", Math.abs(simple.daily - 10.5 / 30.4) < 1e-3);
const batch = compute(
  { scenario: "batch", volume: 100000, caching: true, batch: true, batch: { templateTokens: 600, itemTokens: 350, outputTokens: 40, cacheHitRate: 0.95 } },
  SONNET
);
approx("batch-job monthly (caching + 50% batch)", batch.monthly.usd, 110.85, 0.05);
const chat = compute(
  { scenario: "chat", volume: 1000, caching: true, chat: { systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 2 } },
  SONNET
);
approx("chat per-conversation = cached 2-turn", chat.perUnit.usd, 0.01515);
ok("chat exposes a per-turn curve", Array.isArray(chat.curve) && chat.curve.length === 2);
ok("curve is cumulative", chat.curve[1].cumulativeUsd > chat.curve[0].cumulativeUsd);
eq("uncacheable model reports cachingSupported=false", compute({ scenario: "simple", volume: 1, simple: { inputTokens: 100, outputTokens: 100 } }, NOCACHE).cachingSupported, false);
eq("zero volume → zero monthly", compute({ scenario: "simple", volume: 0, simple: { inputTokens: 100, outputTokens: 100 } }, SONNET).monthly.usd, 0);
// regression: an uncacheable model in a caching+batch batch-job must equal the caching-off price
const bJob = { scenario: "batch", volume: 1, batch: { templateTokens: 600, itemTokens: 350, outputTokens: 40, cacheHitRate: 0.95 } };
approx(
  "uncacheable+batch: caching toggle changes nothing",
  compute({ ...bJob, caching: true, batch: true }, NOCACHE_BATCH).monthly.usd,
  compute({ ...bJob, caching: false, batch: true }, NOCACHE_BATCH).monthly.usd,
  1e-9
);
// regression: per-turn curve cumulative must not drift upward on tiny costs
const tiny = { inputPerM: 0.05, outputPerM: 0.4, cacheReadPerM: null, cacheWritePerM: null, batchDiscount: 0 };
const tinyChat = compute({ scenario: "chat", volume: 1, caching: false, chat: { systemTokens: 10, userTokens: 0, assistantTokens: 0, turns: 100 } }, tiny);
approx("curve final cumulative == per-unit (no rounding drift)", tinyChat.curve[99].cumulativeUsd, tinyChat.perUnit.usd, 1e-9);

console.log("\n— compareModels: ranking —");
const cmp = compareModels({ scenario: "simple", volume: 1000, simple: { inputTokens: 1000, outputTokens: 500 } }, [SONNET, HAIKU]);
ok("cheapest first", cmp.rows[0].model === HAIKU);
ok("cheapest flagged", cmp.rows[0].isCheapest === true);
approx("Sonnet is 3× Haiku here", cmp.rows[1].vsCheapest, 3);
approx("cheapest monthly", cmp.cheapest.monthlyUsd, 3.5);

console.log("\n— pricing.js data integrity —");
ok("at least 20 models", MODELS.length >= 20);
ok("all model ids unique", new Set(MODELS.map((x) => x.id)).size === MODELS.length);
ok("every model has a known provider", MODELS.every((x) => PROVIDERS[x.provider]));
ok("input/output prices positive", MODELS.every((x) => x.inputPerM > 0 && x.outputPerM > 0));
ok("output >= input for every model", MODELS.every((x) => x.outputPerM >= x.inputPerM));
ok("cache read (when present) is cheaper than input", MODELS.every((x) => x.cacheReadPerM == null || x.cacheReadPerM < x.inputPerM));
ok("cache read and write are paired (both null or both set)", MODELS.every((x) => (x.cacheReadPerM == null) === (x.cacheWritePerM == null)));
ok("batch discount is a sane fraction", MODELS.every((x) => x.batchDiscount >= 0 && x.batchDiscount < 1));
ok("default model exists", byId(DEFAULT_MODEL_ID).id === DEFAULT_MODEL_ID);
ok("all default-compare ids resolve", DEFAULT_COMPARE_IDS.every((id) => byId(id).id === id));
// the engine runs cleanly against every real model row
ok("compute works for every real model", MODELS.every((mdl) => {
  const r = compute({ scenario: "chat", volume: 100, caching: true, chat: { systemTokens: 1000, userTokens: 100, assistantTokens: 300, turns: 5 } }, mdl);
  return Number.isFinite(r.monthly.usd) && r.monthly.usd >= 0;
}));
// a known cross-provider sanity check: DeepSeek V4 Flash is cheaper than Claude Opus on the same job
ok("DeepSeek undercuts Opus on a fixed workload", (() => {
  const job = { scenario: "simple", volume: 1000, simple: { inputTokens: 2000, outputTokens: 800 } };
  return compute(job, byId("deepseek-v4-flash")).monthly.usd < compute(job, byId("claude-opus-4-8")).monthly.usd;
})());

console.log(`\n${"=".repeat(46)}`);
console.log(`Result: ${pass} passed, ${fail} failed`);
console.log("=".repeat(46));
if (fail > 0) process.exit(1);
