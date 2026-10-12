import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import { confidenceLabel } from "@/lib/osrs";

export function Confidence({ v }: { v: number }) {
  const c = v >= 70 ? "bg-up" : v >= 40 ? "bg-gold" : "bg-down";
  return (
    <div className="flex items-center gap-1.5" title={`Confidence ${v}/100`}>
      <div className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${c}`} style={{ width: `${v}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{confidenceLabel(v)}</span>
    </div>
  );
}

export function Momentum({ v }: { v: number | null }) {
  if (v == null) return <span className="text-muted-foreground">—</span>;
  const Icon = v > 0.5 ? TrendingUp : v < -0.5 ? TrendingDown : Minus;
  const c = v > 0.5 ? "text-up" : v < -0.5 ? "text-down" : "text-muted-foreground";
  return <span className={`flex items-center gap-1 text-xs ${c}`}><Icon className="h-3.5 w-3.5" />{v > 0 ? "+" : ""}{v.toFixed(1)}%</span>;
}

export function Pressure({ v }: { v: number | null }) {
  if (v == null) return <span className="text-muted-foreground">—</span>;
  const pct = Math.round(v * 100);
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full">
        <div className="bg-up" style={{ width: `${pct}%` }} />
        <div className="bg-down" style={{ width: `${100 - pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>Buyers {pct}%</span><span>Sellers {100 - pct}%</span>
      </div>
    </div>
  );
}
