import { describe, expect, it } from "vitest";
import { parseOsrsGameUpdates, parseOsrsNewsDescription } from "@/lib/osrs-news";

describe("official OSRS update archive parser", () => {
  it("extracts dated game updates while excluding other categories", () => {
    const html = `<article class='news-list-article'>
      <h4><a href='https://secure.runescape.com/m=news/update-notes?oldschool=1'>Update &amp; Notes</a></h4>
      <span class='news-list-article__category'>Game Updates</span>
      <time datetime='2026-12-09'>09 December 2026</time>
      <p class='news-list-article__summary'>Fixes &amp; changes <a>read more</a></p>
    </article>
    <article class='news-list-article'>
      <h4><a href='https://secure.runescape.com/m=news/community?oldschool=1'>Community post</a></h4>
      <span class='news-list-article__category'>Community</span>
      <time datetime='2026-12-08'>08 December 2026</time>
    </article>`;
    expect(parseOsrsGameUpdates(html)).toEqual([
      {
        title: "Update & Notes",
        category: "Game Updates",
        date: "2026-12-09",
        url: "https://secure.runescape.com/m=news/update-notes?oldschool=1",
        summary: "Fixes & changes read more",
      },
    ]);
  });

  it("rejects links outside Jagex's secure news archive", () => {
    const html = `<article class="news-list-article">
      <h4><a href="https://example.com/m=news/fake?oldschool=1">Fake update</a></h4>
      <span class="news-list-article__category">Game Updates</span>
      <time datetime="2026-12-09">09 December 2026</time>
    </article>`;
    expect(parseOsrsGameUpdates(html)).toEqual([]);
  });

  it("decodes numeric entities and repairs common replacement-character apostrophes", () => {
    const html = `<article class='news-list-article'>
      <h4><a href='https://secure.runescape.com/m=news/test?oldschool=1'>A &#x26; B &mdash; It&#39;s here</a></h4>
      <span class='news-list-article__category'>Game Updates</span>
      <time datetime='2026-12-09T12:00:00Z'>09 December 2026</time>
      <p class='news-list-article__summary'>We�re bringing the Christmas 2026 event &amp; rewards.</p>
    </article>`;
    expect(parseOsrsGameUpdates(html)).toEqual([
      {
        title: "A & B - It's here",
        category: "Game Updates",
        date: "2026-12-09",
        url: "https://secure.runescape.com/m=news/test?oldschool=1",
        summary: "We're bringing the Christmas 2026 event & rewards.",
      },
    ]);
  });

  it("extracts a complete description from article metadata", () => {
    const html = `<meta name='description' content="We&#39;re bringing this year to a close &amp; celebrating." />`;
    expect(parseOsrsNewsDescription(html)).toBe(
      "We're bringing this year to a close & celebrating.",
    );
  });
});
