# Monetisation plan

TokenTally reaches a high-value, hard-to-reach audience: developers and technical founders sizing an LLM bill, right at the moment they are deciding what to build on and how to cut cost. The calculator is the free traffic engine; the numbers are never influenced by any commercial arrangement. Four revenue lines, in priority order.

## 1. Affiliate on spend and infra (primary, lowest overhead)

The audience is about to spend money on exactly the tools with referral programmes:

| Slot (in `#partners`) | Programme | Economics |
|-----------------------|-----------|-----------|
| Model gateways | **LLM Gateway referral: 1% of all referred LLM spend**, credited after discounts (needs a $100 top-up to unlock) | recurring %-of-spend, the cleanest fit |
| Vector databases | **Pinecone** runs both a referral and an affiliate programme (apply via partner portal; rates on application) | natural for the RAG preset, where retrieval is the hidden cost |
| LLM observability | Helicone / Langfuse / Portkey have no public self-serve affiliate; pursue as co-marketing or a named sponsor | "you sized it, now watch it live" |

Direct model providers (OpenAI, Anthropic) do **not** run public affiliate programmes, so revenue is built around aggregators and infra, not provider links. Each `#partners` card already carries `rel="sponsored nofollow"` and a visible disclosure (required by the ASA and CAP Code). Activate by joining the programme and setting the tracked `href`.

## 2. Pro tier (the real revenue)

The free calculator stays unlimited. A $9 to $29/mo Pro tier, sold through a merchant-of-record (Lemon Squeezy or Paddle, so VAT is handled), adds what a founder or platform team will pay for:

- **Saved scenarios + shareable team links** (compare last month's assumptions to this month; send a cost model to your CTO or an investor).
- **CSV / PDF export** of a cost model for a budget deck or board memo.
- **Custom / private pricing tables** for negotiated enterprise rates or self-hosted GPU $/token. Genuinely "Pro" and sticky.
- **A calculator API** for teams embedding cost estimates in their own dashboards or CI.
- **Price-change alerts** (the table is already maintained), a recurring-revenue justification.

Build order: save and export first (high value, low build), then custom rates, then API.

## 3. Embeddable widget / vendor BD (high ceiling, later)

An "estimate your LLM cost" widget embedded on an AI-infra company's pricing or docs page is a credible B2B play: those companies already pay for contextual developer placement, and a cost calculator is a natural docs embed. Two forms: a white-label embed licence, or lead-gen that routes "what are you building, expected volume" to a partner. Sell this only after the standalone tool has a developer audience.

## 4. Display / sponsorship (filler, scale-gated)

Developers block behavioural ads, so only contextual networks work: **EthicalAds** (~$2 to $5 CPM, $1,000 advertiser minimum) or **Carbon Ads** (premium dev inventory). At ~$2.50 RPM that is ~$250/mo per 100k pageviews, so a single named infra sponsor of the calculator beats a generic network as soon as there is traffic. One in-content slot is reserved in `<head>` and the layout.

## Traffic strategy

The tool computes a personalised result a summary cannot replace, so it is resistant to AI Overviews. On-page SEO is in place: descriptive title and meta description, canonical URL, Open Graph and Twitter cards, `WebApplication` structured data, `sitemap.xml`, `robots.txt`. The FAQ targets real long-tail queries ("how much does prompt caching save", "why do agent costs grow faster than turns", "what is the batch API discount", "which model is cheapest for my use case"). Shareable result URLs and a strong social card encourage sharing in developer communities. Next step: a short custom domain plus one or two explainer posts linking back, and cross-links with the sister free-tools.

## Compliance and ethics

- Every page carries an "estimate, not advice" disclaimer.
- Affiliate links are disclosed in plain sight and never alter the calculation.
- Prices are dated and unverified figures flagged, so the tool never implies false precision.
- Before taking revenue, confirm the University of Oxford outside-work disclosure and any visa self-employment conditions, and operate under a personal identity. (Carried over from the free-tools portfolio guardrails.)

## Cost base

GitHub Pages hosting is free; no backend means marginal cost per user is effectively zero. The only paid step is an optional custom domain (around $12 a year). The one ongoing task is keeping `pricing.js` current as providers change rates.
