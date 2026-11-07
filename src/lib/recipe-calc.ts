import { geTax } from "./osrs";
import type { MarketItem } from "./osrs.functions";
import { RECIPES, type Recipe } from "./recipes";

export type CalcLine = { item: MarketItem; qty: number; price: number };
export type CalcRecipe = Omit<Recipe, "inputs" | "outputs"> & {
  inputs: CalcLine[]; outputs: CalcLine[]; cost: number; value: number; tax: number; profit: number; extraGp: number; roi: number; members: boolean;
};

/** Scale a priced craft without reapplying tax rounding or caps to a bulk sale. */
export function calcRecipeBatch(recipe: CalcRecipe, crafts: number) {
  if (!Number.isSafeInteger(crafts) || crafts < 1) throw new RangeError("Batch size must be a positive whole number.");
  return {
    inputs: recipe.inputs.map((line) => ({ ...line, qty: line.qty * crafts })),
    outputs: recipe.outputs.map((line) => ({ ...line, qty: line.qty * crafts })),
    cost: recipe.cost * crafts,
    value: recipe.value * crafts,
    tax: recipe.tax * crafts,
    extraGp: recipe.extraGp * crafts,
    profit: recipe.profit * crafts,
    seconds: recipe.time == null ? null : recipe.time * crafts,
  };
}

export function byNameMap(items: MarketItem[]) {
  const m = new Map<string, MarketItem>();
  for (const i of items) {
    const k = i.name.toLowerCase(), prev = m.get(k);
    if (!prev || (prev.high == null && i.high != null)) m.set(k, i);
  }
  return m;
}

/** patientBuy: buy at low (offer). patientSell: sell at high. */
export function calcRecipes(items: MarketItem[], patientBuy: boolean, patientSell: boolean, filter?: (r: Recipe) => boolean): CalcRecipe[] {
  const byName = byNameMap(items);
  return RECIPES.filter((r) => !r.conditional && (!filter || filter(r))).flatMap((r) => {
    const res = (list: Recipe["inputs"], buy: boolean) => list.map((l) => {
      const item = byName.get(l.name.toLowerCase());
      if (!item) return null;
      const price = buy ? (patientBuy ? item.low : item.high) : patientSell ? item.high : item.low;
      return price == null ? null : ({ item, qty: l.qty, price } as CalcLine);
    });
    const ins = res(r.inputs, true), outs = res(r.outputs, false);
    if (ins.includes(null) || outs.includes(null)) return [];
    const inputs = ins as CalcLine[], outputs = outs as CalcLine[];
    const cost = inputs.reduce((s, l) => s + l.price * l.qty, 0);
    const value = outputs.reduce((s, l) => s + l.price * l.qty, 0);
    const tax = outputs.reduce((s, l) => s + geTax(l.price) * l.qty, 0);
    const extraGp = r.extra?.gp ?? 0;
    const profit = value - cost - tax - extraGp;
    return [{ ...r, inputs, outputs, cost, value, tax, profit, extraGp, roi: (profit / Math.max(1, cost + extraGp)) * 100, members: r.members ?? [...inputs, ...outputs].some((l) => l.item.members) }];
  });
}
