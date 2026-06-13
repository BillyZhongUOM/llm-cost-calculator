/*
 * TokenTally — model price tables
 *
 * All prices are USD per 1,000,000 tokens, observed 2026-06-13 from each provider's own
 * pricing page where possible. This is the ONE file that goes stale, so it is kept separate
 * from the engine and every figure is explicit (no derived magic) and dated.
 *
 * Caching is encoded the way each provider actually bills it:
 *   - cacheReadPerM : price to READ a cached prompt prefix (null = provider has no caching)
 *   - cacheWritePerM: price to WRITE the prefix into cache. For providers with a write premium
 *                     (Anthropic) this is > input. For providers that cache automatically with
 *                     no write premium (OpenAI, Google, xAI, DeepSeek) it equals the input price.
 *   - batchDiscount : fraction off input+output on the async batch endpoint (0 = none)
 *   - verified      : true if read off the provider's own current page this session; false if it
 *                     came from a secondary source or was inferred (shown with a caveat in the UI)
 *
 * Simplifications, stated honestly: Gemini's per-hour cache STORAGE fee is not modelled (only
 * the cached-input read rate), and Gemini's >200K-token tier premium is not applied (we use the
 * standard tier). Long-context surcharges and regional Bedrock premiums are out of scope.
 */

export const PRICING_UPDATED = "2026-06-13";

export const PRICING_SOURCES = [
  ["Anthropic", "https://platform.claude.com/docs/en/about-claude/pricing"],
  ["OpenAI", "https://developers.openai.com/api/docs/pricing"],
  ["Google", "https://ai.google.dev/gemini-api/docs/pricing"],
  ["xAI", "https://docs.x.ai/developers/models"],
  ["DeepSeek", "https://api-docs.deepseek.com/quick_start/pricing"],
  ["Mistral", "https://mistral.ai/pricing"],
  ["Together (Llama)", "https://www.together.ai/pricing"],
  ["Cohere", "https://cohere.com/pricing"],
  ["Amazon Bedrock", "https://aws.amazon.com/bedrock/pricing/"],
];

export const PROVIDERS = {
  anthropic: { name: "Anthropic", short: "Claude" },
  openai: { name: "OpenAI", short: "GPT" },
  google: { name: "Google", short: "Gemini" },
  xai: { name: "xAI", short: "Grok" },
  deepseek: { name: "DeepSeek", short: "DeepSeek" },
  mistral: { name: "Mistral", short: "Mistral" },
  meta: { name: "Meta · Together", short: "Llama" },
  cohere: { name: "Cohere", short: "Command" },
  amazon: { name: "Amazon", short: "Nova" },
};

// m(provider, id, name, ctx, in, out, cacheRead, cacheWrite, batch, opts)
const m = (provider, id, name, contextWindow, inputPerM, outputPerM, cacheReadPerM, cacheWritePerM, batchDiscount, opts = {}) => ({
  provider,
  id,
  name,
  contextWindow,
  inputPerM,
  outputPerM,
  cacheReadPerM,
  cacheWritePerM,
  batchDiscount,
  verified: opts.verified !== false,
  popular: !!opts.popular,
  note: opts.note || null,
});

export const MODELS = [
  // Anthropic — fully verified incl. cache multipliers (5-min write = 1.25× input, read = 0.1× input)
  m("anthropic", "claude-fable-5", "Claude Fable 5", 1_000_000, 10, 50, 1.0, 12.5, 0.5),
  m("anthropic", "claude-opus-4-8", "Claude Opus 4.8", 1_000_000, 5, 25, 0.5, 6.25, 0.5, { popular: true }),
  m("anthropic", "claude-sonnet-4-6", "Claude Sonnet 4.6", 1_000_000, 3, 15, 0.3, 3.75, 0.5, { popular: true }),
  m("anthropic", "claude-haiku-4-5", "Claude Haiku 4.5", 200_000, 1, 5, 0.1, 1.25, 0.5, { popular: true }),

  // OpenAI — cached input ≈ 0.1× input, no write premium (auto-cache), batch 50%
  m("openai", "gpt-5.5", "GPT-5.5", 1_000_000, 5, 30, 0.5, 5, 0.5),
  m("openai", "gpt-5.4", "GPT-5.4", 1_050_000, 2.5, 15, 0.25, 2.5, 0.5, { popular: true }),
  m("openai", "gpt-5.4-mini", "GPT-5.4 mini", 1_050_000, 0.75, 4.5, 0.075, 0.75, 0.5),
  m("openai", "gpt-5.4-nano", "GPT-5.4 nano", 1_050_000, 0.2, 1.25, 0.02, 0.2, 0.5),
  m("openai", "gpt-5", "GPT-5", 400_000, 1.25, 10, 0.125, 1.25, 0.5, { popular: true }),
  m("openai", "gpt-5-mini", "GPT-5 mini", 400_000, 0.25, 2, 0.025, 0.25, 0.5),
  m("openai", "gpt-5-nano", "GPT-5 nano", 400_000, 0.05, 0.4, 0.005, 0.05, 0.5, { verified: false, note: "Output and cache rates inferred from the GPT-5 family pattern." }),

  // Google Gemini — cached-input read ≈ 0.1× input; per-hour storage fee NOT modelled; >200K tier not applied
  m("google", "gemini-3.5-flash", "Gemini 3.5 Flash", 1_000_000, 1.5, 9, 0.15, 1.5, 0.5, { note: "Context-cache storage fee ($1/1M/hr) not modelled." }),
  m("google", "gemini-3.1-pro", "Gemini 3.1 Pro", 1_000_000, 2, 12, 0.2, 2, 0.5, { note: "Standard tier shown; prompts over 200K tokens cost more." }),
  m("google", "gemini-2.5-flash", "Gemini 2.5 Flash", 1_000_000, 0.3, 2.5, 0.03, 0.3, 0.5, { popular: true, note: "Cache read estimated at 0.1× input." }),
  m("google", "gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", 1_000_000, 0.1, 0.4, 0.01, 0.1, 0.5, { note: "Cache read estimated at 0.1× input." }),

  // xAI Grok — cached input confirmed $0.20/1M on grok-4.3, no write premium, no batch
  m("xai", "grok-4.3", "Grok 4.3", 1_000_000, 1.25, 2.5, 0.2, 1.25, 0, { popular: true }),

  // DeepSeek — "cache hit" input is the read price; very cheap, no batch
  m("deepseek", "deepseek-v4-flash", "DeepSeek V4 Flash", 1_000_000, 0.14, 0.28, 0.0028, 0.14, 0, { popular: true }),
  m("deepseek", "deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, 0.435, 0.87, 0.003625, 0.435, 0),

  // Mistral — no prompt caching, batch 50%
  m("mistral", "mistral-medium-3.5", "Mistral Medium 3.5", 128_000, 1.5, 7.5, null, null, 0.5),
  m("mistral", "mistral-large-3", "Mistral Large 3", 128_000, 0.5, 1.5, null, null, 0.5),
  m("mistral", "mistral-small-4", "Mistral Small 4", 128_000, 0.1, 0.3, null, null, 0.5),

  // Meta Llama via Together — open-weight serverless, input=output, no cache, no batch
  m("meta", "llama-3.3-70b", "Llama 3.3 70B Turbo", 128_000, 1.04, 1.04, null, null, 0),
  m("meta", "llama-3-8b", "Llama 3 8B Lite", 8_000, 0.14, 0.14, null, null, 0),

  // Cohere — no caching, no batch
  m("cohere", "command-a", "Command A", 256_000, 2.5, 10, null, null, 0, { verified: false, note: "Pricing from secondary aggregators." }),
  m("cohere", "command-r", "Command R", 128_000, 0.5, 1.5, null, null, 0),

  // Amazon Nova on Bedrock — base prices cross-checked, cache rates inferred at 0.1× input, batch 50%
  m("amazon", "nova-pro", "Amazon Nova Pro", 300_000, 0.8, 3.2, 0.08, 0.8, 0.5, { verified: false, note: "Cache read inferred at 0.1× input." }),
  m("amazon", "nova-lite", "Amazon Nova Lite", 300_000, 0.06, 0.24, 0.006, 0.06, 0.5, { verified: false }),
  m("amazon", "nova-micro", "Amazon Nova Micro", 128_000, 0.035, 0.14, 0.0035, 0.035, 0.5, { verified: false }),
];

export const DEFAULT_MODEL_ID = "claude-sonnet-4-6";
export const DEFAULT_COMPARE_IDS = [
  "claude-sonnet-4-6",
  "claude-haiku-4-5",
  "gpt-5.4",
  "gpt-5-mini",
  "gemini-2.5-flash",
  "deepseek-v4-flash",
];

const BY_ID = Object.fromEntries(MODELS.map((x) => [x.id, x]));
export const byId = (id) => BY_ID[id] || BY_ID[DEFAULT_MODEL_ID];
export const supportsCaching = (model) => model.cacheReadPerM != null;
export const supportsBatch = (model) => !!model.batchDiscount;
