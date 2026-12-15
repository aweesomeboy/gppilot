import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { getOsrsGameUpdates } from "@/lib/osrs-news.functions";
import { fmt, geTax } from "@/lib/osrs";
import {
  closePortfolioTrade,
  estimatedLimitReset,
  portfolioTotals,
  type PortfolioTrade,
} from "@/lib/portfolio-tracker";
import type { MarketItem } from "@/lib/osrs.functions";
import type { ScreenerItem } from "@/lib/market-screener";
import { Button } from "@/components/ui/button";

const fieldClass =
  "h-9 min-w-0 rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring";

function localDateTime(value: number) {
  const date = new Date(value - new Date(value).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

export function MarketPortfolio({
  items,
  cash,
  signals,
  trades,
  setTrades,
  storageError,
}: {
  items: MarketItem[];
  cash: number | null;
  signals: ScreenerItem[];
  trades: PortfolioTrade[];
  setTrades: Dispatch<SetStateAction<PortfolioTrade[]>>;
  storageError: string;
}) {
  const [itemId, setItemId] = useState("");
  const [itemQuery, setItemQuery] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [buyPrice, setBuyPrice] = useState("");
  const [boughtAt, setBoughtAt] = useState(() => localDateTime(Date.now()));
  const [closingId, setClosingId] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const news = useQuery({
    queryKey: ["official-osrs-game-updates"],
    queryFn: () => getOsrsGameUpdates(),
    staleTime: 15 * 60 * 1000,
  });
  const selectedItem = items.find((item) => String(item.id) === itemId) ?? items[0];
  const itemMatches = useMemo(
    () =>
      items
        .filter((item) => item.name.toLowerCase().includes(itemQuery.trim().toLowerCase()))
        .slice(0, 10),
    [items, itemQuery],
  );
  const totals = useMemo(() => portfolioTotals(trades, items), [trades, items]);
  const recentSignals = signals
    .filter((item) => item.signal != null)
    .sort((a, b) => Math.abs(b.fluxChange ?? 0) - Math.abs(a.fluxChange ?? 0))
    .slice(0, 3);

  useEffect(() => {
    if (selectedItem && !itemId) {
      setItemId(String(selectedItem.id));
      setItemQuery(selectedItem.name);
    }
    if (selectedItem) setBuyPrice(String(selectedItem.low ?? ""));
  }, [selectedItem, itemId]);

  const addPosition = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const qty = Number(quantity),
      price = Number(buyPrice),
      time = new Date(boughtAt).getTime();
    if (
      !selectedItem ||
      itemQuery.toLowerCase() !== selectedItem.name.toLowerCase() ||
      !Number.isSafeInteger(qty) ||
      qty <= 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(time)
    )
      return;
    setTrades((current) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        itemId: selectedItem.id,
        itemName: selectedItem.name,
        quantity: qty,
        buyPrice: price,
        boughtAt: time,
      },
      ...current,
    ]);
  };

  const closePosition = (event: FormEvent<HTMLFormElement>, trade: PortfolioTrade) => {
    event.preventDefault();
    const price = Number(sellPrice);
    if (!Number.isFinite(price) || price < 0) return;
    setTrades((current) =>
      current.map((entry) => (entry.id === trade.id ? closePortfolioTrade(entry, price) : entry)),
    );
    setClosingId("");
    setSellPrice("");
  };

  const latestUpdates = news.data?.updates ?? [];
  const recentUpdate = latestUpdates.find((update) => {
    const age = Date.now() - Date.parse(`${update.date}T00:00:00Z`);
    return age >= 0 && age < 7 * 86400_000;
  });

  return (
    <section aria-label="Portfolio and market alerts" className="my-5 grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold">My portfolio</h2>
            <p className="text-xs text-muted-foreground">
              Manual trades are saved only in this browser.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">{totals.openTrades.length} open</span>
        </div>
        <div className="my-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <Summary label="Open cost" value={`${fmt(totals.invested, true)} gp`} />
          <Summary
            label="Liquidation estimate"
            value={
              totals.liquidationValue == null
                ? "Unknown"
                : `${fmt(totals.liquidationValue, true)} gp`
            }
          />
          <Summary
            label="Unrealized"
            value={totals.unrealized == null ? "Unknown" : `${fmt(totals.unrealized, true)} gp`}
          />
          <Summary label="Realized" value={`${fmt(totals.realized, true)} gp`} />
        </div>
        {cash != null && (
          <p className="mb-3 text-xs text-muted-foreground">
            Budget remaining after open positions:{" "}
            <span className={cash - totals.invested < 0 ? "text-down" : "text-foreground"}>
              {fmt(cash - totals.invested)} gp
            </span>
          </p>
        )}
        {totals.unknownQuotes > 0 && (
          <p role="status" className="mb-3 text-xs text-gold">
            {totals.unknownQuotes} open position(s) have no current quote; those values remain
            unknown.
          </p>
        )}
        {totals.concentration[0] && totals.concentration[0].percentage >= 50 && (
          <p role="status" className="mb-3 text-xs text-gold">
            {totals.concentration[0].percentage.toFixed(0)}% of open cost is in{" "}
            {totals.concentration[0].itemName}.
          </p>
        )}
        <form onSubmit={addPosition} className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-muted-foreground">
            Item
            <input
              aria-label="Portfolio item"
              value={itemQuery}
              onChange={(event) => setItemQuery(event.target.value)}
              className={fieldClass}
              autoComplete="off"
              required
            />
            {itemQuery && itemQuery.toLowerCase() !== selectedItem?.name.toLowerCase() && (
              <ul
                aria-label="Matching portfolio items"
                className="max-h-32 overflow-auto rounded border border-border"
              >
                {itemMatches.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="w-full px-2 py-1 text-left hover:bg-accent"
                      onClick={() => {
                        setItemId(String(item.id));
                        setItemQuery(item.name);
                        setBuyPrice(String(item.low ?? ""));
                      }}
                    >
                      {item.name}
                    </button>
                  </li>
                ))}
                {itemMatches.length === 0 && (
                  <li className="px-2 py-1 text-muted-foreground">No matching items</li>
                )}
              </ul>
            )}
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Quantity
            <input
              aria-label="Portfolio quantity"
              type="number"
              min="1"
              step="1"
              required
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Buy price per item
            <input
              aria-label="Portfolio buy price"
              type="number"
              min="0"
              step="1"
              required
              value={buyPrice}
              onChange={(event) => setBuyPrice(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Buy time (local)
            <input
              aria-label="Portfolio buy time"
              type="datetime-local"
              required
              value={boughtAt}
              onChange={(event) => setBoughtAt(event.target.value)}
              className={fieldClass}
            />
          </label>
          <Button
            type="submit"
            className="sm:col-span-2"
            disabled={itemQuery.toLowerCase() !== selectedItem?.name.toLowerCase()}
          >
            Track open position
          </Button>
        </form>
        {storageError && (
          <p role="alert" className="mt-2 text-xs text-down">
            {storageError}
          </p>
        )}
        <div className="mt-4 max-h-72 overflow-auto">
          {trades.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              Add a manual position to track invested GP, observed liquidation value, and the
              estimated buy-limit reset.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {trades.slice(0, 30).map((trade) => {
                const open = trade.sellPrice == null;
                const quote = items.find((item) => item.id === trade.itemId)?.low;
                const currentNet =
                  quote == null ? null : (quote - geTax(quote) - trade.buyPrice) * trade.quantity;
                const resetAt = estimatedLimitReset(trade.boughtAt);
                return (
                  <li key={trade.id} className="py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {trade.itemName} · {trade.quantity.toLocaleString()} × {fmt(trade.buyPrice)}{" "}
                        gp
                      </span>
                      <span className={open ? "text-gold" : "text-muted-foreground"}>
                        {open
                          ? "Open"
                          : `Closed · ${fmt((trade.sellPrice! - geTax(trade.sellPrice!) - trade.buyPrice) * trade.quantity)} gp`}
                      </span>
                    </div>
                    {open ? (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                        <span>
                          Observed liquidation P/L:{" "}
                          {currentNet == null ? "Unknown" : `${fmt(currentNet)} gp`}
                        </span>
                        <span>Recorded limit reset: {new Date(resetAt).toLocaleString()}</span>
                      </div>
                    ) : (
                      <p className="mt-1 text-muted-foreground">
                        Sold for {fmt(trade.sellPrice)} gp each ·{" "}
                        {new Date(trade.soldAt ?? trade.boughtAt).toLocaleDateString()}
                      </p>
                    )}
                    {open &&
                      (closingId === trade.id ? (
                        <form
                          onSubmit={(event) => closePosition(event, trade)}
                          className="mt-2 flex flex-wrap gap-2"
                        >
                          <label className="sr-only" htmlFor={`sell-${trade.id}`}>
                            Manual sell price per item
                          </label>
                          <input
                            id={`sell-${trade.id}`}
                            aria-label={`Sell price for ${trade.itemName}`}
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={sellPrice}
                            onChange={(event) => setSellPrice(event.target.value)}
                            placeholder="Sell price per item"
                            className={fieldClass}
                          />
                          <Button size="sm" type="submit">
                            Record sale
                          </Button>
                          <Button
                            size="sm"
                            type="button"
                            variant="ghost"
                            onClick={() => setClosingId("")}
                          >
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mt-1 h-7 px-2"
                          onClick={() => {
                            setClosingId(trade.id);
                            setSellPrice(String(quote ?? ""));
                          }}
                        >
                          Record manual sale
                        </Button>
                      ))}
                  </li>
                );
              })}
            </ul>
          )}
          {trades.length > 30 && (
            <p className="py-2 text-xs text-muted-foreground">
              Showing the 30 most recent of {trades.length} saved trades.
            </p>
          )}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Liquidation uses the latest observed low quote minus GE tax; it is not a guaranteed fill.
          The 4h reset is estimated from your recorded buy time and may differ from the in-game
          rolling limit.
        </p>
      </div>
      <div className="min-w-0 rounded-lg border border-border bg-card p-4">
        <h2 className="font-display text-lg font-semibold">Market & update alerts</h2>
        <p className="text-xs text-muted-foreground">
          Observed changes and official updates are context, not forecasts or item-specific causes.
        </p>
        {recentSignals.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {recentSignals.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 text-sm">
                <span>
                  {item.name} · {item.signal === "dump" ? "down" : "up"}{" "}
                  {Math.abs(item.fluxChange ?? 0).toFixed(1)}% vs 24h
                </span>
                <span className="text-muted-foreground">
                  {item.volumeSpike?.toFixed(1)}× observed 5m volume
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            No current 5-minute volatility signals match the market thresholds.
          </p>
        )}
        <div className="mt-4 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Official OSRS game updates</h3>
            <a
              href={news.data?.source ?? "https://secure.runescape.com/m=news/archive?oldschool=1"}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-gold underline"
            >
              Jagex news archive
            </a>
          </div>
          {recentUpdate && (
            <p role="status" className="mt-2 rounded border-l-2 border-gold bg-gold/10 p-2 text-xs">
              A game update was posted in the last 7 days. Review relevant markets; no item impact
              is inferred.
            </p>
          )}
          {news.isPending ? (
            <p className="mt-2 text-xs text-muted-foreground">Loading official updates…</p>
          ) : news.isError ? (
            <p role="status" className="mt-2 text-xs text-muted-foreground">
              Official updates are unavailable right now. Market alerts still use observed data.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {latestUpdates.slice(0, 4).map((update) => (
                <li key={`${update.date}-${update.url}`} className="text-xs">
                  <a
                    href={update.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-gold underline"
                  >
                    {update.title}
                  </a>
                  <span className="ml-2 text-muted-foreground">{update.date}</span>
                  {update.summary && (
                    <p className="mt-0.5 text-muted-foreground">{update.summary}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            Recent official updates flag context only; market moves may have unrelated causes.
          </p>
        </div>
      </div>
    </section>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border/70 p-2">
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono font-medium">{value}</p>
    </div>
  );
}
