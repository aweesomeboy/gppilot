import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { BookOpen, Search, TrendingUp } from "lucide-react";
import { iconUrl, marketQuery, slugify } from "@/lib/osrs";

export function SiteHeader() {
  const { data } = useQuery(marketQuery);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  const hits = useMemo(() => {
    if (!data || q.length < 2) return [];
    const s = q.toLowerCase();
    return data.items.filter((i) => i.name.toLowerCase().includes(s)).slice(0, 8);
  }, [data, q]);

  const tab = "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
  return (
    <header className="border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-4">
        <Link to="/" className="font-display text-2xl font-bold leading-none text-gold">
          <span className="block text-xs tracking-[0.3em]">OSRS</span>Flipstone
        </Link>
        <div className="relative flex-1 max-w-xl">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Jump to item"
            className="w-full rounded-lg border border-input bg-card py-2.5 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
          {hits.length > 0 && (
            <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
              {hits.map((h) => (
                <button
                  key={h.id}
                  onClick={() => { setQ(""); nav({ to: "/item/$slug", params: { slug: slugify(h.name) } }); }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <img src={iconUrl(h.icon)} alt="" className="h-6 w-6 object-contain" />
                  {h.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <nav className="mx-auto flex max-w-7xl justify-center gap-2 px-4 pb-3">
        <Link to="/" className={tab} activeOptions={{ exact: true }} activeProps={{ className: "bg-up/15 !text-up" }}>
          <TrendingUp className="h-4 w-4" /> GE Tracker
        </Link>
        <Link to="/recipes" className={tab} activeProps={{ className: "bg-gold/15 !text-gold" }}>
          <BookOpen className="h-4 w-4" /> Recipe Profit
        </Link>
      </nav>
    </header>
  );
}

export function Gp({ v, short }: { v: number | null; short?: boolean }) {
  return null as unknown as JSX.Element ?? (v && short);
}
