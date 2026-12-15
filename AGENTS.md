<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Calculate recipe-page totals through the shared recipe calculator so independent buy/sell modes use the same pricing and tax rules as item pages.
- Share range-filter controls and browser-safe matching between market and recipe lists; active numeric ranges exclude unknown values rather than treating them as zero.
- Keep quick presets and removable active pills in the shared ListFilters control, writing the same range state as Advanced Ranges so all list surfaces retain identical matching rules.
- Size expanded recipe breakdowns to their table's scroll container so totals stay visible on narrow screens.
- Keep decanting volume normalization and opportunity ranking in the browser-safe recipe-volume module; observed volume must not be presented as guaranteed fills or earnings.
- Use the shared RecipeBatchPlanner on both recipe surfaces and scale shared calculator results per craft, preserving per-item tax rounding and keeping batch estimates separate from opportunity ranking and alerts.
- Source crafting facts from the bundled Wiki-template snapshot refreshed with scripts/import-wiki-recipes.py; retain curated decants/sets as overlays, and keep structural recipe discovery independent of market valuation so missing quotes and conditional yields never imply free materials or guaranteed profit.
- Keep market-hub calculations in the browser-safe market-screener module with tests; coffer uses separately sourced GE guide prices (never store value or live midpoint), and flux compares the last completed 5m window with the 24h baseline, so missing observations stay unknown.
- Serve public flip suggestions through the same shared flip filtering and screener calculations as the market hub; validate and bound every API query parameter and never expose private data.
- Serve High Alch and Market Flux APIs through shared market-tab matching and screener calculations; one matching function prevents plugin and website rules from diverging.
- Generate market summaries on explicit request through a validated server function using AI Gateway; use bounded current-result observations and hide stale summaries so inference never revalues trades or silently repeats after filters change.
- Use d3-zoom for synchronized price/volume time domains and visible-window axis scaling; filter Live observations to a timestamp-based 24-hour window so sparse data never extends the selected period, and preserve zoom when toggling chart settings.
- Keep the initial Live domain at 24 hours while allowing panning through available observations; use a shared nearest-observation crosshair for mouse and persistent touch details so dragging and pinching do not depend on chart tooltips.
- Import GE set contents with scripts/import-wiki-sets.py and generate both directions in the shared recipe catalog; use set-screener for input-limit and budget bottlenecks so all set surfaces share pricing and no missing quote becomes free.

- Keep strategy category thresholds and default sorting in browser-safe market-categories, applied by shared screeners and public APIs, so plugin presets cannot drift from the website.
- Dehydrate and hydrate the per-request QueryClient through the router so live market observations stay identical during initial server/client rendering.

- Keep horizontally scrollable data tables within their page width and use opaque sticky label cells; the market hub uses the available desktop width so wide opportunity columns remain accessible without changing calculations.

- Keep historical win-rate and average-net-ROI thresholds in the browser-safe time-arbitrage module; server eligibility checks sample size only so user-selected lower thresholds are not silently overridden.

- Scope Time Arbitrage workstation styling and palette to its page marker, preserving other market pages and phone card layouts.
