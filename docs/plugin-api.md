# GpPilot plugin: copy this prompt into GitHub Copilot

Update my RuneLite plugin to use the same categories and server-side ordering as the GpPilot website.

## Connection

- Production API base: `https://gppilot.lovable.app/api/public`
- GET `/flips`, `/alerts`, `/alch`, `/flux`, `/time-arbitrage`. No API key or login is required.
- The website changes must be published before production supports the new `category` parameter.

## Public time arbitrage opportunities

`GET /time-arbitrage` returns public opportunities using the same Weird Gloop 90-day training history, RuneScape Wiki 30-day holdout candles, eligibility filters, and ranking as the canonical `/time-arbitrage` page. To bound public-feed cold scans, the API analyzes the top 48 candidates by observed last-hour volume; the website page continues to scan its full top 240. The endpoint accepts no query parameters; any query string returns 400. It is unauthenticated, supports CORS `GET` and `OPTIONS` from any origin, and responds to preflight with 204. Successful calculations are cached per server worker for 15 minutes; response cache headers are `max-age=15, s-maxage=900, stale-while-revalidate=300`. The caches reduce repeat scans but do not prevent cold-start failures. A prior successful calculation is returned with `stale: true` after a source failure. A cold market/history failure returns 502. When all candidate histories fail, server logs include aggregate candidate and per-source failure counts only, without item IDs or raw upstream error messages.

The JSON response fields are:

- `source`: string.
- `generatedAt`: ISO timestamp string for calculation completion.
- `priceUpdatedAt`: ISO timestamp string from the latest quote, or null if quote timestamps are unavailable.
- `stale`: boolean.
- `total`, `count`: equal numbers of returned opportunities; there is no pagination.
- `totals`: object with numeric `trades`, `wins`, and `winPct`.
- `items`: array of opportunities. Each object has numeric `id`; string `name`; numeric `expectedBuyGp`, `expectedSellGp`, `expectedNetGp`, `expectedNetPct`, `trades`, `wins`, `winPct`, `confidenceScore`, `trainingCycles`, `holdHours`, `buyHour`, `sellHour`, `volume24h`, and `qualityScore`; and `buyLimit` (number or null).

`buyHour` and `sellHour` are UTC. `expectedBuyGp`/`expectedSellGp` are medians from historical holdout candles; `expectedNetGp`/`expectedNetPct`, trade counts, win percentage, and confidence describe historical validation, not guaranteed fills or future performance. `qualityScore` is the website's default ranking heuristic. `volume24h` is observed history, not guaranteed liquidity. Use `generatedAt` and `priceUpdatedAt` to assess age; `stale` denotes source fallback in the calculation and does not change just because a CDN cache is serving a previously successful response. The feed contains public market opportunities only, never browser-local manual plans, account settings, or other private data. Preserve freshness fields and avoid presenting estimates as guaranteed profits. The web page route is `/time-arbitrage`; `/arbitrage` is not a route.

## Public cash plan

Example production URL: `https://gppilot.lovable.app/api/public/plan?cash=5000000&slots=8`

`GET /api/public/plan` returns a read-only plan from the shared site flip calculations. `cash` is required and must be a positive safe integer in GP. `slots` defaults to 8 and accepts integers 1–8. Unknown, repeated, malformed, or invalid parameters return 400. The endpoint requires no API key or login, allows CORS GET/OPTIONS from any origin, and answers OPTIONS with 204.

The planner applies the website's Balanced flip risk gates and default potential ordering. It excludes unprofitable candidates, divides cash equally among viable ranked candidates, skips candidates that cannot buy one item with their current share, and recomputes the share for the remaining picks. Quantity is capped at each item's known 4h buy limit. Remaining cash after a limit cap is left unallocated; total cost cannot exceed the supplied stack.

Response: `updatedAt` (ISO timestamp from the market snapshot), integer `totalCost`, integer `totalProfit`, and `items[]`. Item fields: `itemId` (integer), `name` (string), `buyPrice`, `sellPrice`, `quantity`, `cost`, and `profit` (whole-GP integers), `roi` (decimal percentage: net profit divided by cost × 100), `volume24h` (observed trades), and `confidence` (0–100). Profit is net of GE tax. This feed is public market data only and contains no player/account data. Observed volume and expected estimates are not guarantees of fills, liquidity, or earnings.

## Public alerts

`GET /alerts` is a dedicated ranked alert feed, not an alias for `/flips`. It combines the website's existing flip/alchemy calculations with observed dump/pump signals. The endpoint is stateless and requires no API key or login. Examples:

- `/alerts?cash=5000000&minProfit=100&minConfidence=40&limit=10`
- `/alerts?types=dump,pump&minSpike=2&minChange=5&risk=aggressive`
- `/alerts?types=alch&maxPrice=50000&minRoi=5&minBudgetedProfit=10000`
- `/alerts?include=2,42&exclude=42` (exclude takes precedence)

All parameters are optional. `types` is a comma-separated unique subset of `flip,alch,dump,pump` (default: `flip,dump`). `cash` is a nonnegative integer GP budget. `membership=all|p2p|f2p` and `risk=conservative|balanced|aggressive` default to `all` and `balanced`; risk applies to flips, dumps, and pumps, not alchemy. `q` searches item names and is limited to 100 characters. `limit` is 1–25 and defaults to 10.

The supported thresholds are `minProfit`, `minConfidence`, `minLimit`, `minBudgetedProfit`, `minSpike`; inclusive min/max pairs `Roi`, `Volume`, `Price`, and `Change` (for example, `minRoi=5&maxRoi=30`). `include` and `exclude` accept comma-separated unique positive item IDs, up to 200 IDs each; when both are supplied, `exclude` takes precedence. Profit and ROI can be negative; change is signed. Volume, confidence (0–100), limit, price, and spike are nonnegative. Price means item buy price (patient buy for flips and market signals, instant buy for alchemy). Budgeted profit means profit estimated across the affordable quantity; alchemy uses the shared rune-inclusive alchemy limit estimate. A bound on an unknown metric excludes that item. Bounds are finite, within JavaScript's safe-number magnitude, and min cannot exceed max. Duplicate, unknown, malformed, or invalid parameters return 400.

The response envelope is `source`, `generatedAt` (ISO generation timestamp), `priceUpdatedAt` (ISO timestamp from the market snapshot), `total`, `count`, `limit`, `filters`, and `items`. `total` counts all matching alerts before applying `limit`. `filters` contains normalized values and defaults, including sorted `include` and `exclude` ID arrays.

Each item includes `alertKey` (`type:id:roundedBuy:roundedSell`), `type`, `score`, `reason`, `id`, `name`, `slug`, full HTTPS `itemPath` on `gppilot.lovable.app`, `iconUrl`, `members`, `buyPrice`, `sellPrice`, `netProfit`, `roiPercent`, `buyLimit4h`, `affordableQuantity`, `budgetedProfit`, `volume24h`, `confidence`, `signal`, `priceChangePercent`, and `volumeSpike`. The key uses buy and sell prices rounded to the nearest GP, so it remains stable between observations with the same prices and changes when either rounded price changes. Missing metrics are `null`. Flip profit already includes GE tax. The deterministic score combines budgeted profit (30%), ROI (25%), observed volume (20%), and confidence (25%); dump/pump scores blend 90% of that score with 10% spike strength. Unknown budgeted profit contributes zero. Reasons state confidence and, for signals, observed price change and volume spike. Score is not a forecast or guarantee of fills, rebounds, or earnings.

## AI item recommendation

`POST /recommendation` returns one concise, informational recommendation for buying or selling an item. It requires no API key or login; the server uses AI Gateway and derives every market observation from its current RuneScape Wiki price snapshot and the website's shared screener calculations. The body accepts exactly the following fields:

```json
{ "itemId": 2, "action": "buy" }
```

`itemId` must be a positive safe integer, and `action` must be `buy` or `sell`. Client-supplied prices, prompts, market observations, and account data are rejected. A successful response has this shape:

```json
{
  "itemId": 2,
  "action": "buy",
  "priceUpdatedAt": "2026-12-14T19:00:00.000Z",
  "signal": "caution",
  "recommendation": "Buy: Recent activity is limited, so consider waiting for clearer price evidence."
}
```

`signal` is specific to the requested action: `favorable`, `caution`, `avoid`, or `hold`. Unknown source observations remain `null`; observed volume is historical activity and never promises fills, liquidity, or earnings. The recommendation is plain text, non-empty, and at most 240 characters. The complete JSON response is capped at 4 KiB; the plugin client uses a 12-second request timeout. Responses are `no-store` and support CORS `OPTIONS`/`POST`. Invalid bodies return 400, unknown item IDs 404, and market/provider failures 502.

To limit inference costs, successful results are memoized per worker for up to 60 seconds, keyed by snapshot, item, and action, with a 64-entry bound; failed inferences are not cached. Cache misses are additionally limited to six AI calls per minute per `CF-Connecting-IP` on each worker, returning 429 with `Retry-After` when exceeded. The address is used only as an in-memory throttle key and is not sent to AI. When the header is absent, requests share one per-worker bucket. Both controls are best-effort and isolate-local, not global: traffic distributed across worker instances is not aggregated, and a deployment that does not strip spoofed client headers cannot rely on that header for identity. Global abuse controls require hosting-level infrastructure that is not configured by this endpoint.

## Professional controls

1. Type: Flips / High Alch segmented selector.
2. Category dropdown, using the values below. High Alch only supports All, High volume, High ROI, Quick scalps.
3. Sort dropdown and ascending/descending selector.
4. Cash stack, risk (Flips only), membership, profitable-only, search, refresh, and optional advanced numeric ranges.
   Reset category to `all` when changing type. Preserve cash and membership. Reset pagination when any filter changes. Switching category resets sort to its default; subsequent custom sorting overrides that default.

## Categories (server-owned rules)

| Label         | category value | Rule                                                     | Default sort                            |
| ------------- | -------------- | -------------------------------------------------------- | --------------------------------------- |
| All           | all            | No extra restriction                                     | flips: potential; alch: alchProfit      |
| High volume   | high-volume    | Daily volume >=25,000                                    | volume                                  |
| High ROI      | high-roi       | Selected type's ROI >=5%                                 | flips: roi; alch: alchRoi               |
| Market dumps  | dump           | Existing 5m dump radar signal                            | volumeSpike                             |
| Market pumps  | pump           | Existing 5m pump radar signal                            | momentum                                |
| Safe & stable | safe-stable    | Confidence >=80, volume >=1,000, absolute flip ROI <=10% | confidence                              |
| Quick scalps  | quick-scalps   | Known 4h buy limit >=1,000                               | flips: potential; alch: alchLimitProfit |

Dumps/pumps use `/flips?category=dump` or `/flips?category=pump` within the Flips type. They remain subject to the chosen flip risk profile, budget and manual filters. Use `/flux?radar=dump|pump` only for a dedicated radar view; Flux response fields differ from Flips. Categories intersect with manual filters; do not implement independent category thresholds in Java.

## Examples

- `/flips?category=high-volume&cash=5000000&risk=balanced&profitable=true`
- `/flips?category=high-roi&cash=5000000&risk=aggressive&sort=roi&direction=desc`
- `/flips?category=dump&cash=5000000&risk=aggressive`
- `/flips?category=pump&risk=aggressive&sort=momentum`
- `/flips?category=safe-stable&cash=5000000`
- `/flips?category=quick-scalps&cash=5000000&profitable=true`
- `/alch?category=high-volume&cash=5000000&mode=instant&profitable=true&sort=alchHourly`

## Valid sort values

- Flips: `name`, `potential`, `profit`, `roi`, `volume`, `low`, `limit`, `confidence`, `momentum`, `volumeSpike`, `fluxChange`.
- High Alch: `name`, `buyPrice`, `highalch`, `alchCost`, `alchProfit`, `alchRoi`, `alchHourly`, `limit`, `alchLimitProfit`, `quantity`, `volume`, `lastTrade`.
- Flux: `name`, `high`, `low`, `fluxChange`, `momentum`, `recentVolume`, `volumeSpike`, `volume`, `confidence`, `lastTrade`.
  Omit `sort` to use the category default. `direction=desc` is default; use `asc` for lowest first. Sort on the server before pagination, not only within downloaded results.

## Filters and pagination

All: `cash` (nonnegative integer GP), `membership=all|p2p|f2p`, `q` (max 100 chars), `minVolume`, `maxVolume`, `limit` (1–100, default 50), `offset` (0–1,000,000, default 0).
Flips: `risk=conservative|balanced|aggressive` (default balanced), `profitable=true|false` (default false), min/max pairs `Price`, `Profit`, `Roi`, `Limit`, `Potential`, `Confidence`, `Momentum`.
Alch: `mode=instant|patient`, `profitable=true|false`, min/max pairs `Price`, `Profit`, `Roi`, `Hourly`, `Limit`.
Flux: `radar=all|dump|pump`, min/max pairs `Change`, `Spike`, `RecentVolume`, `Confidence`, `Momentum`.
Never send duplicate, unknown, NaN or infinite parameters. Numeric range bounds are inclusive. Encode queries using OkHttp HttpUrl.Builder.

## JSON and Java DTOs

Response envelope: `source`, `priceUpdatedAt` (ISO timestamp), `total`, `count`, `offset`, `limit`, `filters`, `items`; Alch/Flux also have `assumptions`.
Common item fields: `id`, `name`, `slug`, `itemPath`, `iconUrl`, `members`, `buyLimit4h`, `volume24h`, `volumePressure`, `confidence`, `momentumPercent`, `lastTrade` (Unix seconds).
Flips additionally: `buyPrice` (patient buy), `sellPrice` (patient sell), `margin`, `geTax`, `netProfit`, `roiPercent`, `profitPerLimit`, `affordableQuantity`, `budgetedProfit`, `signal` (dump/pump/null), `priceChangePercent`, `volumeSpike`, `volume5m`.
Alch additionally: `buyPrice`, `alchValue`, `totalCost`, `profitPerAlch`, `roiPercent`, `hourlyProfitEstimate`, `profitPerLimit`, `affordableQuantity`.
Flux additionally: `instantBuyPrice`, `instantSellPrice`, `signal`, `priceChangePercent`, `volumeSpike`, `volume5m`, `averageBuyPrice5m`, `averageSellPrice5m`, `averageBuyPrice24h`, `averageSellPrice24h`.
Use nullable boxed Long/Double fields for metrics; never turn null into zero. Ignore unknown JSON fields for forward compatibility.

## Networking and safety

Use async OkHttp requests, a 15-second timeout, cancellation/debouncing when filters change, and update Swing components on the EDT. Prevent old responses from replacing newer filter results. Refresh no more than once per minute; use priceUpdatedAt and show stale-data status. 400 means invalid query; 502 means price source unavailable. Preserve last successful results with a stale indicator on failure, not empty fake data.
Tax is already included in netProfit (2%, capped at 5M per item); never subtract it twice. Alch has no GE sales tax. Volume is observed activity, not your queue position or a guaranteed fill time. Dumps are not guaranteed rebounds; pumps are not automatic buy recommendations. Safe & stable and Quick scalps are screening labels, not guarantees. Recommendations remain informational; never automate GE buying, selling or cancellation.

## Copy into Copilot: icon and API caching

Implement plugin-side caching without duplicating server-owned filters or calculations.

- Use RuneLite `ItemManager.getImage(itemId)` and reuse its cached images. If an external fallback is needed, download asynchronously and use a bounded cache keyed by item ID and icon URL; never fetch during painting or each price refresh.
- Cache successful JSON for 60 seconds, keyed by complete endpoint and normalized query (including category, cash, risk, ranges, sort, direction and pagination). Limit the cache to 50 entries and deduplicate requests for the same key.
- Render cached rows immediately; refresh expired entries in the background. Never show results belonging to a different query. Preserve the last successful response for that query on failure and mark its data stale using `priceUpdatedAt`.
- Refresh the active query at most once per minute, debounce typing by 250ms, cancel obsolete calls and reject out-of-order replies with a request-generation check. Use asynchronous OkHttp and timeouts. Retry transient failures with capped exponential backoff, honor `Retry-After` on 429, and do not retry 400 automatically.
- Keep icons and rows visible while numbers update; update Swing on the EDT without blocking the EDT or RuneLite client thread. Cancel calls and stop timers when the plugin shuts down.
- Test query-key isolation, expiry, bounded eviction, request deduplication, stale fallback and out-of-order responses. Keep missing metrics nullable.

Caching reduces network requests and flicker, but cannot guarantee uptime, immediate image availability, fill speed or Plugin Hub approval. This prompt changes the external plugin; there is no Java plugin source in this website repository.
