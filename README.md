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

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Public market APIs for plugins

After publishing, all endpoints accept unauthenticated GET requests and return public market data only. CORS allows external plugins; OPTIONS returns 204. The website and APIs share their calculations and matching rules.

- Flips: `https://gppilot.lovable.app/api/public/flips?cash=5000000&risk=balanced&minVolume=1000`
- High Alch: `https://gppilot.lovable.app/api/public/alch?cash=5000000&mode=instant&profitable=true&minVolume=1000`
- Market Flux: `https://gppilot.lovable.app/api/public/flux?cash=5000000&radar=dump&minVolume=1000`

### Shared High Alch / Flux parameters

`cash` (optional nonnegative integer GP budget), `membership=all|p2p|f2p`, `q` (item search, max 100 characters), `minVolume`, `maxVolume` (24h trades), `direction=asc|desc`, `limit=1..100` (default 50), `offset=0..1000000` (default 0). Numeric bounds are inclusive; missing metrics fail active ranges. All numbers must be finite and within JavaScript's safe integer magnitude. Unknown or repeated parameters return 400.

### High Alch

`mode=instant|patient` (default instant), `profitable=true|false|1|0` (default false), plus min/max pairs: `Price`, `Profit`, `Roi`, `Hourly`, `Limit` (e.g. `minProfit=500&maxProfit=5000`). Profit/ROI ranges refer to alchemy, not flipping. Buy-price budget filtering matches the site; affordable quantity and budgeted 4h profit include the instant-buy Nature rune cost. Assumes Magic 55, a fire staff and 1,200 casts/hour; alchemy has no GE sales tax. Missing rune prices exclude unvalued alchs.

`sort=name|buyPrice|highalch|alchCost|alchProfit|alchRoi|alchHourly|limit|alchLimitProfit|quantity|volume|lastTrade` (default alchProfit). `quantity` sorts the same item-quantity metric as the site; displayed `affordableQuantity` includes rune cost.

Items include buy price, alch value, total item+rune cost, profit per alch, ROI, hourly estimate, budgeted profit per limit, affordable quantity, 4h limit, volume, pressure, confidence, momentum, last-trade time and item identity/link/icon.

### Market Flux

`radar=all|dump|pump` (default all), plus min/max pairs: `Change` (signed %), `Spike` (volume multiplier), `RecentVolume` (5m trades), `Confidence`, `Momentum`. `sort=name|high|low|fluxChange|momentum|recentVolume|volumeSpike|volume|confidence|lastTrade` (default volumeSpike).

Only radar signals are returned: last completed 5m average differs from the 24h average by at least 5%, volume is at least 2× baseline and the 5m window has at least 10 trades. Missing observations never become signals. Items include dump/pump direction, signed price change, volume spike, 5m and 24h prices/volume, instant buy/sell prices, confidence, momentum and item identity/link/icon.

### Responses and freshness

JSON includes `source`, `priceUpdatedAt`, `total`, `count`, `limit`, `offset`, normalized `filters`, calculation `assumptions`, and `items`. Missing values are `null`; no session or API key is needed. Success responses use `max-age=15, s-maxage=60, stale-while-revalidate=60`; prices may be cached. Use `priceUpdatedAt` to assess freshness and avoid excessive polling. Invalid requests return 400 with `error` and `details`; unavailable live prices return 502. Volume, hourly earnings and limit fills are estimates, not guarantees.

### Website categories and plugin integration

Flips and High Alch now accept `category` with matching website presets and category-specific default sorts. Explicit `sort` overrides the default; manual filters intersect with the category. See [copy-ready Copilot instructions](docs/plugin-api.md) for the complete contract, examples, supported categories, and null/freshness handling.
