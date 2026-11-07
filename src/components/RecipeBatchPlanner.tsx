import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { calcRecipeBatch, type CalcRecipe } from "@/lib/recipe-calc";
import { fmt, iconUrl, signed, slugify } from "@/lib/osrs";

function duration(seconds: number | null) {
  if (seconds == null) return "Unknown";
  if (seconds === 0) return "Instant (NPC/GE)";
  if (seconds < 60) return `${Number(seconds.toFixed(1))}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = Number((seconds % 60).toFixed(1));
  return [hours ? `${hours}h` : "", minutes ? `${minutes}m` : "", rest ? `${rest}s` : ""].filter(Boolean).join(" ");
}

export function RecipeBatchPlanner({ recipe, size, onSizeChange }: { recipe: CalcRecipe; size: string; onSizeChange: (size: string) => void }) {
  const id = useId();
  const count = Number(size);
  const valid = size.trim() !== "" && Number.isSafeInteger(count) && count >= 1;
  const batch = valid ? calcRecipeBatch(recipe, count) : null;
  return <section aria-label={`Batch planner for ${recipe.name}`} className="mt-4 min-w-0 border-t border-border pt-4">
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <h3 className="text-sm font-semibold">Batch estimate</h3>
      <label htmlFor={id} className="text-xs text-muted-foreground">Batch size (crafts)</label>
      <Input id={id} type="number" min={1} step={1} value={size} onChange={(e) => onSizeChange(e.target.value)} aria-invalid={!valid} aria-describedby={!valid ? `${id}-error` : undefined} className="w-28 bg-card font-mono" />
    </div>
    {!batch ? <p id={`${id}-error`} className="text-xs text-down">Enter a positive whole number of crafts.</p> : <>
      <div className="grid gap-4 md:grid-cols-2">
        {[{ title: "Materials needed", lines: batch.inputs }, { title: "Expected outputs", lines: batch.outputs }].map(({ title, lines }) => <div key={title} className="min-w-0">
          <h4 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h4>
          <ul className="space-y-2">{lines.map((line) => <li key={line.item.id} className="flex min-w-0 items-center gap-2 text-sm">
            <img src={iconUrl(line.item.icon)} alt="" className="h-7 w-7 shrink-0 object-contain" />
            <Link to="/item/$slug" params={{ slug: slugify(line.item.name) }} className="min-w-0 flex-1 break-words hover:text-gold">{line.item.name}</Link>
            <span className="shrink-0 font-mono">× {fmt(line.qty)}</span>
          </li>)}</ul>
        </div>)}
      </div>
      <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-xs">
        <dt className="text-muted-foreground">Total processing time (est.)</dt><dd className="text-right font-mono">{duration(batch.seconds)}</dd>
        <dt className="text-muted-foreground">Material cost</dt><dd className="text-right font-mono">{fmt(batch.cost)} gp</dd>
        {recipe.extra && <><dt className="text-muted-foreground">{recipe.extra.label}</dt><dd className="text-right font-mono">{fmt(batch.extraGp)} gp</dd></>}
        <dt className="text-muted-foreground">Total output value</dt><dd className="text-right font-mono">{fmt(batch.value)} gp</dd>
        <dt className="text-muted-foreground">GE tax (2%)</dt><dd className="text-right font-mono">−{fmt(batch.tax)} gp</dd>
        <dt className="font-semibold">Expected net profit</dt><dd className={`text-right font-mono font-semibold ${batch.profit >= 0 ? "text-up" : "text-down"}`}>{signed(batch.profit, false)} gp</dd>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">At current selected buy/sell prices, after tax and listed fees. Processing excludes trading and travel; fills and profit are not guaranteed.</p>
    </>}
  </section>;
}