# TokenTally — LLM API cost calculator

Live: **https://billyzhonguom.github.io/llm-cost-calculator/**

A free, client-side calculator that estimates what LLM API usage actually costs, and compares providers on your exact workload. It models the three things most "tokens times price" calculators skip:

1. **Prompt caching** — a repeated prefix billed at the cache-read rate (~0.1x input), after the provider's write premium or first-call cost.
2. **Batch discounts** — the ~50% async discount, where a provider offers one.
3. **The agent / chatbot context tax** — every turn re-sends the whole history, so cost compounds turn by turn. TokenTally sums each turn explicitly and shows how much caching claws back. A flat per-step estimate can be off by 2x or more on a long agent run.

No backend, no sign-up, nothing leaves your browser except the share link you choose to copy.

## Why it exists

The market is full of token-times-price comparison tables, and they all stop at the easy part. The cost that surprises teams is the agent loop, where a 12-step run does not bill 12 small prompts, it bills a prompt that grows toward 20,000 tokens, again and again. No calculator surveyed modelled that turn by turn. This one does, and it turns the result into advice ("your toggles save $X/mo", "caching is costing you here, turn it off") rather than a bare number.

## Scenarios

| Scenario | Models | Volume unit |
|----------|--------|-------------|
| Single call | one prompt in, one answer out | calls / month |
| Chatbot | multi-turn thread, context grows each turn | conversations / month |
| Agent | tool loop, context piles up each step | runs / month |
| RAG | template + retrieved chunks + question | queries / month |
| Batch | template + per-item, async discount | items / month |

## Architecture

Vanilla HTML, CSS and ES modules. No framework, no build step.

```
index.html     structure, SEO, JSON-LD
styles.css     design system (amber-on-slate instrument, light + dark)
engine.js      pure cost maths, no DOM (unit-tested)
pricing.js     dated model price tables with confidence flags
app.js         DOM wiring, charts (hand-rolled SVG), URL state
test.mjs       49 hand-computed assertions
assets/        favicon, OG card + generator
serve.py       local dev server only (port 8220, no-store)
```

`engine.js` is the maths and is independent of the price tables, so it stays correct as prices change. The model is one line:

```
cost = fresh_input x in + cache_read x read + cache_write x write + output x out
```

The work is counting the tokens honestly per scenario, especially `multiTurnCalls()`, which models context growth, and the incremental prefix-caching split.

## Run the tests

```bash
node test.mjs        # 49 assertions, must stay green
```

Tests use small fixed price fixtures with hand-computed reference values, plus data-integrity checks over the real `pricing.js` table.

## Prices

Read from each provider's own pricing page on the date shown in `pricing.js` (`PRICING_UPDATED`). Figures from secondary sources or inferred from a family pattern are flagged `verified: false` and shown with a caveat in the UI. Gemini's per-hour cache storage fee and over-200K tier premium are not modelled; image, audio, embedding and fine-tuning costs are out of scope.

To update prices: edit the rows in `pricing.js`, bump `PRICING_UPDATED`, and re-run `node test.mjs`.

## Deploy

GitHub Pages from `main` (root), `.nojekyll` present. Push and wait 1 to 3 minutes for the rebuild. Re-run `python3 assets/make_og.py` if the branding or copy on the social card changes.

## Disclaimer

A planning estimate, not a bill or financial advice. Real costs move with your actual token counts, cache hit rates and retries. Verify against a provider invoice before committing a budget.

MIT licensed.
