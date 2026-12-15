export type OsrsGameUpdate = {
  title: string;
  category: string;
  date: string;
  url: string;
  summary: string;
};

function text(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseOsrsGameUpdates(html: string): OsrsGameUpdate[] {
  const updates: OsrsGameUpdate[] = [];
  for (const [, article] of html.matchAll(
    /<article class=['"]news-list-article['"]>([\s\S]*?)<\/article>/gi,
  )) {
    if (!article) continue;
    const titleMatch = article.match(
      /<h4[^>]*>[\s\S]*?<a[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i,
    );
    const categoryMatch = article.match(
      /class=['"]news-list-article__category['"][^>]*>([\s\S]*?)<\/span>/i,
    );
    const dateMatch = article.match(/<time[^>]*datetime=['"](\d{4}-\d{2}-\d{2})['"]/i);
    const summaryMatch = article.match(
      /class=['"]news-list-article__summary['"][^>]*>([\s\S]*?)<\/p>/i,
    );
    if (
      !titleMatch ||
      !categoryMatch ||
      !dateMatch ||
      text(categoryMatch[1] ?? "") !== "Game Updates"
    )
      continue;
    let url: URL;
    try {
      url = new URL(titleMatch[1] ?? "");
    } catch {
      continue;
    }
    if (
      url.protocol !== "https:" ||
      url.hostname !== "secure.runescape.com" ||
      !url.pathname.startsWith("/m=news/")
    )
      continue;
    const title = text(titleMatch[2] ?? "");
    if (!title) continue;
    updates.push({
      title,
      category: "Game Updates",
      date: dateMatch[1] ?? "",
      url: url.toString(),
      summary: text(summaryMatch?.[1] ?? ""),
    });
  }
  return updates;
}
