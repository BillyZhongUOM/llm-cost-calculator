/*
 * TokenTally — LLM / AI API cost engine
 *
 * Pure calculation module (no DOM): unit-tested under Node (test.mjs) and imported by
 * the browser UI (app.js). Prices live in pricing.js; THIS file is only the maths, so it
 * stays correct no matter how the price tables change.
 *
 * The whole model is one line:
 *   cost = freshInput·inPrice + cacheRead·readPrice + cacheWrite·writePrice + output·outPrice
 * (all per million tokens). What separates this from the simple "tokens × price" calculators
 * is how each scenario FILLS IN those token counts:
 *
 *   1. Prompt caching. A repeated prefix (system prompt, retrieved context, conversation so
 *      far) is billed at the cache-read rate (~0.1× input) instead of full input, after a
 *      one-off cache-write premium (~1.25× input). Modelled per call, not hand-waved.
 *   2. Batch discounts. Asynchronous batch endpoints are typically ~50% off input+output.
 *   3. Agentic / multi-turn context growth. Every turn re-sends the GROWING history, so the
 *      prompt billed per turn rises each turn and total cost compounds super-linearly in the
 *      number of turns. This is the cost that surprises people, and the calculators miss it.
 *
 * Every price is USD per 1,000,000 tokens. Estimate, not a bill.
 */

export const PER_M = 1_000_000;

/** Round to a sensible number of decimal places without dragging in float dust. */
export const round = (n, dp = 6) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};

// ---------------------------------------------------------------------------
// Token estimation (a deliberate approximation, clearly labelled in the UI)
// ---------------------------------------------------------------------------

/**
 * Rough token count for a piece of text. Real tokenisers are model-specific BPE and ship
 * multi-megabyte vocab files; for cost ESTIMATION the ~4-characters-per-token rule for
 * English is close enough, cross-checked against a word-based estimate so very short or
 * code-heavy text does not collapse to zero.
 */
export function estimateTokens(text) {
  if (!text) return 0;
  const chars = text.length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(Math.ceil(chars / 4), Math.ceil(words * 1.3));
}

// ---------------------------------------------------------------------------
// Low level: the cost of ONE API call
// ---------------------------------------------------------------------------

/**
 * Cost of a single call.
 *
 * @param {{input:number, output:number, cacheRead?:number, cacheWrite?:number}} call
 *   `input` is the TOTAL prompt tokens. `cacheRead` and `cacheWrite` are the parts of that
 *   prompt served from / written to cache; the remainder is billed as fresh input.
 * @param {object} price  a model price row (…PerM fields, USD per 1e6 tokens). When the model
 *   has no caching (cacheReadPerM == null) read/write fall back to the input price, which makes
 *   any cached call collapse to exactly its no-caching cost. So an uncacheable model is never
 *   over-charged for a cache split it cannot use.
 * @param {{batch?:boolean}} opts  batch applies the model's async discount to input+output.
 */
export function callCost(call, price, { batch = false } = {}) {
  const input = Math.max(0, call.input || 0);
  const cacheRead = Math.max(0, call.cacheRead || 0);
  const cacheWrite = Math.max(0, call.cacheWrite || 0);
  const fresh = Math.max(0, input - cacheRead - cacheWrite);
  const output = Math.max(0, call.output || 0);

  const cacheable = price.cacheReadPerM != null;
  const readPerM = price.cacheReadPerM ?? price.inputPerM;
  const writePerM = price.cacheWritePerM ?? price.inputPerM;

  let inCost = fresh * price.inputPerM;
  let outCost = output * price.outputPerM;
  let readCost = cacheRead * readPerM;
  let writeCost = cacheWrite * writePerM;

  if (batch && price.batchDiscount) {
    const keep = 1 - price.batchDiscount; // discount applies to standard input + output
    inCost *= keep;
    outCost *= keep;
    // When the model has no caching, read/write fell back to the input price, so those tokens
    // are really standard input and the batch discount must apply to them too (else an
    // uncacheable model in a caching+batch comparison is silently over-charged).
    if (!cacheable) { readCost *= keep; writeCost *= keep; }
  }

  // Keep full precision internally. Rounding per call and THEN multiplying by a large monthly
  // volume amplifies rounding error into real dollars, so we round only at display / final total.
  const usd = (inCost + outCost + readCost + writeCost) / PER_M;
  return {
    usd,
    promptTokens: input,
    freshInput: fresh,
    cacheRead,
    cacheWrite,
    output,
    parts: {
      input: inCost / PER_M,
      output: outCost / PER_M,
      cacheRead: readCost / PER_M,
      cacheWrite: writeCost / PER_M,
    },
  };
}

/** Sum the cost of an array of call specs under one price. */
export function aggregateCalls(calls, price, opts = {}) {
  const parts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let usd = 0;
  let promptTokens = 0;
  let outputTokens = 0;
  for (const c of calls) {
    const cc = callCost(c, price, opts);
    usd += cc.usd;
    promptTokens += cc.promptTokens;
    outputTokens += cc.output;
    parts.input += cc.parts.input;
    parts.output += cc.parts.output;
    parts.cacheRead += cc.parts.cacheRead;
    parts.cacheWrite += cc.parts.cacheWrite;
  }
  return { usd, promptTokens, outputTokens, parts, calls: calls.length };
}

// ---------------------------------------------------------------------------
// Scenario builders — translate human inputs into call specs
// ---------------------------------------------------------------------------

/**
 * One representative call where a fixed prefix can be cached. Used by the single-call,
 * RAG and batch scenarios, which repeat an independent call many times: across the month a
 * `hitRate` fraction of the prefix is read from cache, the rest is (re)written.
 */
export function blendedCall({ fresh, prefix, output, hitRate = 0, caching = false }) {
  const f = Math.max(0, fresh);
  const p = Math.max(0, prefix);
  const input = f + p;
  if (!caching || p <= 0) return { input, output };
  const h = Math.min(1, Math.max(0, hitRate));
  return { input, output, cacheRead: p * h, cacheWrite: p * (1 - h) };
}

/**
 * Build the per-turn calls for a multi-turn conversation or agent loop, where every turn
 * re-sends the system prompt plus the whole conversation so far plus a new message.
 *
 * With caching on, this models idealised incremental prefix caching: each turn reads the
 * already-cached prefix at the cache-read rate and writes only the newly-stabilised delta,
 * so the big repeated prefix stops being billed at full input price.
 */
export function multiTurnCalls({
  systemTokens = 0,
  userTokens = 0,
  assistantTokens = 0,
  turns = 1,
  caching = false,
}) {
  const calls = [];
  let history = 0; // accumulated prior user + assistant tokens
  for (let k = 0; k < turns; k++) {
    const prefix = systemTokens + history; // stable part, re-sent every turn
    const input = prefix + userTokens; // plus this turn's new user message
    const output = assistantTokens;
    if (caching && (systemTokens + history) > 0) {
      let cacheRead, cacheWrite;
      if (k === 0) {
        cacheRead = 0;
        cacheWrite = systemTokens; // cold start: cache the system prompt
      } else {
        cacheWrite = userTokens + assistantTokens; // the delta that just stabilised
        cacheRead = prefix - cacheWrite; // everything cached on previous turns
      }
      calls.push({ input, output, cacheRead, cacheWrite });
    } else {
      calls.push({ input, output });
    }
    history += userTokens + assistantTokens;
  }
  return calls;
}

// ---------------------------------------------------------------------------
// Top level: cost a whole workload for one model
// ---------------------------------------------------------------------------

export const SCENARIOS = {
  simple: { unit: "call", verb: "API calls", label: "Single call" },
  chat: { unit: "conversation", verb: "conversations", label: "Chatbot" },
  agent: { unit: "run", verb: "agent runs", label: "Agent / tool loop" },
  rag: { unit: "query", verb: "RAG queries", label: "RAG question answering" },
  batch: { unit: "item", verb: "items", label: "Batch job" },
};

/** Days per month used to turn a monthly figure into a daily one. */
const DAYS_PER_MONTH = 30.4;

/**
 * Cost a workload under one model's price.
 *
 * @param {object} input  the workload (scenario + per-scenario token pattern + monthly volume)
 * @param {object} price  one model price row
 * @returns a normalised result with per-unit, monthly, daily and annual cost, plus (for chat
 *   and agent) the per-turn cumulative curve that shows context cost compounding.
 */
export function compute(input, price) {
  const scenario = input.scenario || "simple";
  const caching = !!input.caching;
  const batch = !!input.batch && scenario !== "chat" && scenario !== "agent";
  const volume = Math.max(0, input.volume || 0);
  const cachingSupported = price.cacheReadPerM != null;

  let perUnit; // aggregate-shaped { usd, promptTokens, outputTokens, parts, calls }
  let curve = null; // [{ turn, usd, cumulativeUsd, promptTokens }] for chat / agent

  if (scenario === "chat" || scenario === "agent") {
    const p = input[scenario] || {};
    const calls = multiTurnCalls({
      systemTokens: p.systemTokens || 0,
      userTokens: p.userTokens || 0,
      assistantTokens: p.assistantTokens || 0,
      turns: Math.max(1, Math.round(p.turns || 1)),
      caching,
    });
    perUnit = aggregateCalls(calls, price);
    let cumulative = 0;
    curve = calls.map((c, i) => {
      const cc = callCost(c, price);
      cumulative += cc.usd; // accumulate raw; round only the stored display value (no per-turn drift)
      return { turn: i + 1, usd: round(cc.usd, 8), cumulativeUsd: round(cumulative, 8), promptTokens: cc.promptTokens };
    });
  } else {
    let call;
    const p = input[scenario] || {};
    if (scenario === "rag") {
      call = blendedCall({
        fresh: (p.retrievedTokens || 0) + (p.questionTokens || 0),
        prefix: p.systemTokens || 0,
        output: p.answerTokens || 0,
        hitRate: p.cacheHitRate ?? 0.9,
        caching,
      });
    } else if (scenario === "batch") {
      call = blendedCall({
        fresh: p.itemTokens || 0,
        prefix: p.templateTokens || 0,
        output: p.outputTokens || 0,
        hitRate: p.cacheHitRate ?? 0.9,
        caching,
      });
    } else {
      // simple
      const prefix = Math.min(p.cachedPrefixTokens || 0, p.inputTokens || 0);
      call = blendedCall({
        fresh: (p.inputTokens || 0) - prefix,
        prefix,
        output: p.outputTokens || 0,
        hitRate: p.cacheHitRate ?? 1,
        caching,
      });
    }
    perUnit = aggregateCalls([call], price, { batch });
  }

  const monthlyUsd = round(perUnit.usd * volume, 6);
  return {
    scenario,
    unit: SCENARIOS[scenario].unit,
    caching,
    batch,
    cachingSupported,
    volume,
    perUnit,
    monthly: {
      usd: monthlyUsd,
      promptTokens: perUnit.promptTokens * volume,
      outputTokens: perUnit.outputTokens * volume,
      parts: {
        input: round(perUnit.parts.input * volume, 6),
        output: round(perUnit.parts.output * volume, 6),
        cacheRead: round(perUnit.parts.cacheRead * volume, 6),
        cacheWrite: round(perUnit.parts.cacheWrite * volume, 6),
      },
    },
    daily: round(monthlyUsd / DAYS_PER_MONTH, 6),
    annual: round(monthlyUsd * 12, 2),
    curve,
  };
}

// ---------------------------------------------------------------------------
// Comparison across models (the differentiation centrepiece)
// ---------------------------------------------------------------------------

/**
 * Run the SAME workload across many models and rank them by monthly cost.
 * The token pattern does not depend on price, so each model is just a re-pricing.
 *
 * @returns {{rows: Array, cheapest: object}} rows sorted cheapest-first, each with the
 *   multiple of the cheapest (`vsCheapest`) and the monthly saving against the dearest.
 */
export function compareModels(input, models) {
  const rows = models
    .map((m) => {
      const res = compute(input, m);
      return {
        model: m,
        monthlyUsd: res.monthly.usd,
        perUnitUsd: res.perUnit.usd,
        cachingSupported: res.cachingSupported,
        result: res,
      };
    })
    .sort((a, b) => a.monthlyUsd - b.monthlyUsd);

  if (!rows.length) return { rows, cheapest: null, dearest: null };
  const cheapest = rows[0];
  const dearest = rows[rows.length - 1];
  for (const row of rows) {
    row.isCheapest = row === cheapest;
    row.vsCheapest = cheapest.monthlyUsd > 0 ? round(row.monthlyUsd / cheapest.monthlyUsd, 2) : 1;
    row.saveVsDearest = round(dearest.monthlyUsd - row.monthlyUsd, 2);
  }
  return { rows, cheapest, dearest };
}

// ---------------------------------------------------------------------------
// Scenario presets — realistic token patterns so the tool is useful in one click
// ---------------------------------------------------------------------------

export const PRESETS = {
  simple: {
    scenario: "simple",
    label: "Single call",
    blurb: "One prompt in, one answer out. The baseline.",
    caching: false,
    batch: false,
    volume: 50000,
    simple: { inputTokens: 1500, outputTokens: 600, cachedPrefixTokens: 0, cacheHitRate: 1 },
  },
  chat: {
    scenario: "chat",
    label: "Chatbot",
    blurb: "A support or assistant chat that re-sends the whole thread each turn.",
    caching: true,
    batch: false,
    volume: 20000,
    chat: { systemTokens: 1200, userTokens: 120, assistantTokens: 350, turns: 8 },
  },
  agent: {
    scenario: "agent",
    label: "Agent / tool loop",
    blurb: "A coding or research agent looping over tools, context piling up every step.",
    caching: true,
    batch: false,
    volume: 3000,
    agent: { systemTokens: 2500, userTokens: 900, assistantTokens: 700, turns: 12 },
  },
  rag: {
    scenario: "rag",
    label: "RAG Q&A",
    blurb: "Retrieve chunks, stuff them in the prompt, answer the question.",
    caching: true,
    batch: false,
    volume: 40000,
    rag: { systemTokens: 800, retrievedTokens: 3500, questionTokens: 80, answerTokens: 450, cacheHitRate: 0.9 },
  },
  batch: {
    scenario: "batch",
    label: "Batch job",
    blurb: "Classify or extract over a large dataset on the async batch endpoint.",
    caching: true,
    batch: true,
    volume: 500000,
    batch: { templateTokens: 600, itemTokens: 350, outputTokens: 40, cacheHitRate: 0.95 },
  },
};
