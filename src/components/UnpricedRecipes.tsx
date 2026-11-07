import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { fmt, slugify } from "@/lib/osrs";
import type { MarketItem } from "@/lib/osrs.functions";
import type { Recipe } from "@/lib/recipes";

/** Existing recipes stay discoverable without inventing prices for missing quotes. */
export function UnpricedRecipes({ recipes, items }: { recipes: Recipe[]; items: MarketItem[] }) {
  if (!recipes.length) return null;
  const marketNames = new Set(items.map((item) => item.name.toLowerCase()));
  return <div className="mt-4 border-t border-border pt-4">
    <h3 className="mb-2 text-sm font-semibold">Other recipes · profit unavailable ({recipes.length})</h3>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead className="bg-muted/40 text-muted-foreground"><tr><th className="p-2">Recipe / requirements</th><th className="p-2">Materials</th><th className="p-2">Outputs</th><th className="p-2">Profit</th></tr></thead>
        <tbody>{recipes.map((recipe) => <tr key={recipe.name} className="border-b border-border/60 align-top">
          <td className="p-2"><div className="font-medium">{recipe.name}</div><div className="mt-1 text-muted-foreground">{[recipe.skill, recipe.method, recipe.tools?.join(", ")].filter(Boolean).join(" · ")}</div>{recipe.notes && <p className="mt-1 max-w-sm text-muted-foreground">{recipe.notes}</p>}{recipe.source && <a href={recipe.source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-gold">OSRS Wiki <ExternalLink className="h-3 w-3" /></a>}</td>
          {[recipe.inputs, recipe.outputs].map((lines, side) => <td key={side} className="p-2"><ul className="space-y-1">{lines.map((line, index) => <li key={`${line.name}-${index}`}>{fmt(line.qty)} × {marketNames.has(line.name.toLowerCase()) ? <Link to="/item/$slug" params={{ slug: slugify(line.name) }} className="hover:text-gold">{line.name}</Link> : <span>{line.name}</span>}</li>)}</ul>{side === 0 && recipe.extra && <div className="mt-1">{fmt(recipe.extra.gp)} gp · {recipe.extra.label}</div>}</td>)}
          <td className="p-2 text-muted-foreground">—<div className="mt-1 max-w-40">{recipe.conditional ? "Conditional yield; see Wiki requirements" : "Missing GE quote or non-tradeable material"}</div></td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}