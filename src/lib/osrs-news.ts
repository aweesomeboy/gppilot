export type OsrsGameUpdate = {
  title: string;
  category: string;
  date: string;
  url: string;
  summary: string;
};

function text(value: string) {
  let decoded = value
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ");

  const namedEntities: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    hellip: "...",
    rsquo: "'",
    lsquo: "'",
    rdquo: '"',
    ldquo: '"',
  };

  for (let pass = 0; pass < 2; pass += 1) {
    decoded = decoded
      .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
        const codePoint = Number.parseInt(hex, 16);
        return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : "\uFFFD";
      })
      .replace(/&#([0-9]+);?/g, (_, decimal: string) => {
        const codePoint = Number.parseInt(decimal, 10);
        return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : "\uFFFD";
      })
      .replace(/&([a-z]+);?/gi, (entity, name: string) =>
        namedEntities[name.toLowerCase()] ?? entity,
      );
  }

  decoded = decoded
    .replace(/\uFFFD(?=(?:re|ll|ve|s|t|d|m)\b)/gi, "'")
    .replace(/([A-Za-z])\uFFFD([A-Za-z])/g, "$1'$2")
    .replace(/\uFFFD/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (/[ÃÂâ]/u.test(decoded)) {
    try {
      const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
      const repaired = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (repaired && !repaired.includes("\uFFFD")) decoded = repaired;
    } catch {
      // Keep the original text if it is not valid mojibake.
    }
  }

  return decoded.replace(/\s+/g, " ").trim();
}

export function parseOsrsNewsDescription(html: string): string {
  for (const attribute of ["og:description", "description"]) {
    const metaMatch = html.match(
      new RegExp(
        `<meta[^>]+(?:property|name)\\s*=\\s*["']${attribute.replace(":", "\\:")}["'][^>]*>`,
        "i",
      ),
    );
    if (!metaMatch) continue;
    const contentMatch = metaMatch[0].match(/content\s*=\s*(["'])([\s\S]*?)\1/i);
    if (contentMatch?.[2]) return text(contentMatch[2]);
  }
  return "";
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
    const dateMatch = article.match(
      /<time[^>]*datetime=['"](\d{4}-\d{2}-\d{2})(?:T[^'"]*)?['"]/i,
    );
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
