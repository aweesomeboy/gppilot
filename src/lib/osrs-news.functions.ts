import { createServerFn } from "@tanstack/react-start";
import {
  parseOsrsGameUpdates,
  parseOsrsNewsDescription,
  type OsrsGameUpdate,
} from "./osrs-news";

const NEWS_ARCHIVE = "https://secure.runescape.com/m=news/archive";
const NEWS_URL = "https://secure.runescape.com/m=news/archive?oldschool=1";
const USER_AGENT = "GpPilot OSRS market alerts";
let cached: { at: number; updates: OsrsGameUpdate[] } | null = null;

async function fetchMonth(year: number, month: number) {
  const url = new URL(NEWS_ARCHIVE);
  url.searchParams.set("oldschool", "1");
  url.searchParams.set("year", String(year));
  url.searchParams.set("month", String(month));
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Official OSRS news archive returned ${response.status}.`);
  const html = new TextDecoder("utf-8").decode(await response.arrayBuffer());
  const updates = parseOsrsGameUpdates(html);

  return Promise.all(
    updates.map(async (update) => {
      if (update.summary && !update.summary.includes("\uFFFD") && update.summary.length >= 80) {
        return update;
      }
      try {
        const detailResponse = await fetch(update.url, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(8000),
        });
        if (!detailResponse.ok) return update;
        const detailHtml = new TextDecoder("utf-8").decode(await detailResponse.arrayBuffer());
        const summary = parseOsrsNewsDescription(detailHtml);
        return summary ? { ...update, summary } : update;
      } catch {
        return update;
      }
    }),
  );
}

export const getOsrsGameUpdates = createServerFn({ method: "GET" }).handler(async () => {
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) return { ...cached, source: NEWS_URL };
  const now = new Date();
  const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const [current, previous] = await Promise.all([
    fetchMonth(now.getUTCFullYear(), now.getUTCMonth() + 1),
    fetchMonth(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth() + 1),
  ]);
  const updates = [...current, ...previous]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);
  cached = { at: Date.now(), updates };
  return { ...cached, source: NEWS_URL };
});
