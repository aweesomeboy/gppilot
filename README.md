# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Historical Wiki price storage

Apply the SQL migration in `supabase/migrations` to the connected Supabase project. The hourly collector is exposed as an authenticated `POST /api/cron/collect-wiki-hourly`; the GitHub Actions schedule calls it at minute 5 of every hour. Configure repository secrets `GPILOT_APP_URL` (the deployed site URL) and `LOVABLE_CRON_SECRET` (matching the server environment). The endpoint uses the server-only Supabase service-role client.

Run the one-time Wiki history backfill after migrating, from an environment with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured:

```sh
bun run backfill:wiki-history
```

The backfill includes items passing the current time-arbitrage prefilter and spaces Wiki requests at least one second apart. Rows store their `1h` or `6h` resolution separately because observations at the same item and hour can otherwise collide.

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Public market APIs for plugins

After publishing, all endpoints accept unauthenticated GET requests and return public market data only. CORS allows external plugins; OPTIONS returns 204. The website and APIs share their calculations and matching rules.

- Flips: `https://gppilot.lovable.app/api/public/flips?cash=5000000&risk=balanced&minVolume=1000`
- Ranked alerts: `https://gppilot.lovable.app/api/public/alerts?cash=5000000&minProfit=100&limit=10`
- Market signals: `https://gppilot.lovable.app/api/public/alerts?types=dump,pump&minSpike=2&minChange=5&risk=aggressive`
- Alert item selection: `https://gppilot.lovable.app/api/public/alerts?include=2,42&exclude=42`
- High Alch: `https://gppilot.lovable.app/api/public/alch?cash=5000000&mode=instant&profitable=true&minVolume=1000`
- Market Flux: `https://gppilot.lovable.app/api/public/flux?cash=5000000&radar=dump&minVolume=1000`
- Time arbitrage opportunities: `https://gppilot.lovable.app/api/public/time-arbitrage`
- Cash plan: `https://gppilot.lovable.app/api/public/plan?cash=5000000&slots=8`

### Ranked alerts

`GET /api/public/alerts` is a stateless alert feed using existing shared flip/alchemy calculations and observed market signals. Optional parameters: `types=flip,alch,dump,pump` (comma-separated, default `flip,dump`), `cash` (nonnegative integer GP), `membership=all|p2p|f2p`, `risk=conservative|balanced|aggressive`, `include` and `exclude` (comma-separated unique positive item IDs, up to 200 each; exclude takes precedence), `q` (max 100 characters), `limit=1..25` (default 10), `minProfit`, `minConfidence`, `minLimit`, `minBudgetedProfit`, `minSpike`, and inclusive min/max pairs for `Roi`, `Volume`, `Price`, and `Change`. Numeric thresholds must be finite and within JavaScript's safe-number magnitude; negative profit, ROI, and change thresholds are allowed. Volume, confidence, limit, price, and spike are nonnegative; confidence is at most 100. Minimums cannot exceed maximums. Price means item buy price (patient for flips, instant for alchemy); budgeted profit means estimated profit for the affordable quantity. Active bounds exclude unknown values. Unknown, duplicate, malformed, or out-of-range parameters return 400.

The response envelope is `source`, `generatedAt`, `priceUpdatedAt` (from the market snapshot), `total`, `count`, `limit`, `filters`, and `items`. `filters` returns normalized values including sorted `include` and `exclude` arrays. `total` counts all matches before applying the response limit. Each item includes `alertKey` (`type:id:roundedBuy:roundedSell`), `type`, `score`, `reason`, `id`, `name`, `slug`, full HTTPS `itemPath`, `iconUrl`, `members`, `buyPrice`, `sellPrice`, `netProfit`, `roiPercent`, `buyLimit4h`, `affordableQuantity`, `budgetedProfit`, `volume24h`, `confidence`, `signal`, `priceChangePercent`, and `volumeSpike`. `alertKey` changes when rounded buy/sell prices change; unavailable numeric values are `null`. Score combines budgeted profit, ROI, observed volume, and confidence, with additional volume-spike weighting for dump/pump alerts. Reasons state confidence and include observed price change and spike details for signals. Scoring ranks current observations; it does not predict fills, earnings, or rebounds. See [the full plugin API contract](docs/plugin-api.md#public-alerts) for scoring details and examples.

### Shared High Alch / Flux parameters

`cash` (optional nonnegative integer GP budget), `membership=all|p2p|f2p`, `q` (item search, max 100 characters), `minVolume`, `maxVolume` (24h trades), `direction=asc|desc`, `limit=1..100` (default 50), `offset=0..1000000` (default 0). Numeric bounds are inclusive; missing metrics fail active ranges. All numbers must be finite and within JavaScript's safe integer magnitude. Unknown or repeated parameters return 400.

### High Alch

`mode=instant|patient` (default instant), `profitable=true|false|1|0` (default false), plus min/max pairs: `Price`, `Profit`, `Roi`, `Hourly`, `Limit` (e.g. `minProfit=500&maxProfit=5000`). Profit/ROI ranges refer to alchemy, not flipping. Buy-price budget filtering matches the site; affordable quantity and budgeted 4h profit include the instant-buy Nature rune cost. Assumes Magic 55, a fire staff and 1,200 casts/hour; alchemy has no GE sales tax. Missing rune prices exclude unvalued alchs.

`sort=name|buyPrice|highalch|alchCost|alchProfit|alchRoi|alchHourly|limit|alchLimitProfit|quantity|volume|lastTrade` (default alchProfit). `quantity` sorts the same item-quantity metric as the site; displayed `affordableQuantity` includes rune cost.

Items include buy price, alch value, total item+rune cost, profit per alch, ROI, hourly estimate, budgeted profit per limit, affordable quantity, 4h limit, volume, pressure, confidence, momentum, last-trade time and item identity/link/icon.

### Market Flux

`radar=all|dump|pump` (default all), plus min/max pairs: `Change` (signed %), `Spike` (volume multiplier), `RecentVolume` (5m trades), `Confidence`, `Momentum`. `sort=name|high|low|fluxChange|momentum|recentVolume|volumeSpike|volume|confidence|lastTrade` (default volumeSpike).

Only radar signals are returned: last completed 5m average differs from the 24h average by at least 5%, volume is at least 2× baseline and the 5m window has at least 10 trades. Missing observations never become signals. Items include dump/pump direction, signed price change, volume spike, 5m and 24h prices/volume, instant buy/sell prices, confidence, momentum and item identity/link/icon.

### Time arbitrage opportunities

`GET /api/public/time-arbitrage` returns public opportunities using the same Weird Gloop 90-day training history, RuneScape Wiki 30-day holdout candles, eligibility filters, and ranking as the `/time-arbitrage` page. To bound public-feed cold scans, the API analyzes the top 48 candidates by observed last-hour volume; the website page continues to scan its full top 240. The API has no query parameters; requests with any query parameter return 400. It is unauthenticated, supports CORS `GET`/`OPTIONS` from any origin, and returns 204 to `OPTIONS`. Successful calculations are cached per server worker for 15 minutes and responses advertise `max-age=15, s-maxage=900, stale-while-revalidate=300`. These caches reduce repeat scans but do not prevent cold-start failures. A prior successful calculation is returned with `stale: true` if refresh fails; a cold market/history failure returns 502. When all candidate histories fail, server logs contain only aggregate candidate and per-source failure counts, not item IDs or upstream error text.

The response contains `source` (string), `generatedAt` (ISO timestamp), `priceUpdatedAt` (ISO timestamp or null when source quote timestamps are unavailable), `stale` (boolean), `total` and `count` (equal number of returned items), `totals` (`trades`, `wins`, `winPct`, all numbers), and `items`. Each item contains `id` (number), `name` (string), `expectedBuyGp`, `expectedSellGp`, `expectedNetGp`, `expectedNetPct`, `trades`, `wins`, `winPct`, `confidenceScore`, `trainingCycles`, `holdHours`, `buyHour`, `sellHour`, `volume24h`, and `qualityScore` (numbers), plus `buyLimit` (number or null). Hours are UTC. Compare `generatedAt` and `priceUpdatedAt` with the current time; `stale` indicates source fallback during calculation, while CDN caching can also make a successful response older than its generated timestamp. Expected prices, net values, and win metrics describe historical holdout observations; quality score is a ranking heuristic, not a forecast.

The feed contains only public opportunity calculations, not browser-local manual plans, user accounts, or private data. Expected values and observed volume do not guarantee fills, liquidity, rebounds, or earnings. Use `stale`, `generatedAt`, and `priceUpdatedAt` to communicate freshness. The canonical website page is `/time-arbitrage`.

### Public cash plan

`GET /api/public/plan?cash=5000000&slots=8` creates a read-only public plan from the shared flip calculations. `cash` is required and must be a positive safe integer in GP; `slots` is optional, defaults to 8, and must be an integer from 1 to 8. Unknown, repeated, malformed, or invalid parameters return 400. The endpoint is unauthenticated, supports CORS GET/OPTIONS from any origin, and OPTIONS returns 204.

Candidates use the website's Balanced flip risk gates and default potential ranking, with unprofitable flips excluded. The plan divides cash equally across viable ranked items, dropping candidates that cannot buy one item at the current share and recalculating the share across the remaining picks. Quantity is capped by the item's known 4h buy limit. Cash left because of a buy-limit cap remains unallocated; `totalCost` never exceeds `cash`.

The response contains `updatedAt` (ISO market snapshot timestamp), integer `totalCost`, integer `totalProfit`, and `items`. Each item contains `itemId`, `name`, integer `buyPrice`, integer `sellPrice`, integer `quantity`, integer `cost`, integer `profit` (net of GE tax), `roi` (decimal percentage, `profit / cost * 100`), `volume24h` (observed trades), and `confidence` (0–100). No user/account data is used. Prices, volume, confidence, and expected profit do not guarantee fills, liquidity, or earnings.

### Responses and freshness

JSON includes `source`, `priceUpdatedAt`, `total`, `count`, `limit`, `offset`, normalized `filters`, calculation `assumptions`, and `items`. Missing values are `null`; no session or API key is needed. Success responses use `max-age=15, s-maxage=60, stale-while-revalidate=60`; prices may be cached. Use `priceUpdatedAt` to assess freshness and avoid excessive polling. Invalid requests return 400 with `error` and `details`; unavailable live prices return 502. Volume, hourly earnings and limit fills are estimates, not guarantees.

### Website categories and plugin integration

Flips and High Alch now accept `category` with matching website presets and category-specific default sorts. Explicit `sort` overrides the default; manual filters intersect with the category. See [copy-ready Copilot instructions](docs/plugin-api.md) for the complete contract, examples, supported categories, and null/freshness handling.
