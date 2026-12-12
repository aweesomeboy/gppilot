# GpPilot plugin: copy this prompt into GitHub Copilot

Update my RuneLite plugin to use the same categories and server-side ordering as the GpPilot website.

## Connection
- Production API base: `https://gppilot.lovable.app/api/public`
- GET `/flips`, `/alch`, `/flux`. No API key or login is required.
- The website changes must be published before production supports the new `category` parameter.

## Professional controls
1. Type: Flips / High Alch segmented selector.
2. Category dropdown, using the values below. High Alch only supports All, High volume, High ROI, Quick scalps.
3. Sort dropdown and ascending/descending selector.
4. Cash stack, risk (Flips only), membership, profitable-only, search, refresh, and optional advanced numeric ranges.
Reset category to `all` when changing type. Preserve cash and membership. Reset pagination when any filter changes. Switching category resets sort to its default; subsequent custom sorting overrides that default.

## Categories (server-owned rules)
| Label | category value | Rule | Default sort |
|---|---|---|---|
| All | all | No extra restriction | flips: potential; alch: alchProfit |
| High volume | high-volume | Daily volume >=25,000 | volume |
| High ROI | high-roi | Selected type's ROI >=5% | flips: roi; alch: alchRoi |
| Market dumps | dump | Existing 5m dump radar signal | volumeSpike |
| Market pumps | pump | Existing 5m pump radar signal | momentum |
| Safe & stable | safe-stable | Confidence >=80, volume >=1,000, absolute flip ROI <=10% | confidence |
| Quick scalps | quick-scalps | Known 4h buy limit >=1,000 | flips: potential; alch: alchLimitProfit |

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
