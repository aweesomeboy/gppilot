import type { MarketItem } from './osrs.functions';
import { calcRecipes, type CalcRecipe } from './recipe-calc';
import { recipeVolume } from './recipe-volume';
import { computeMetrics } from './osrs';

export function setCapacity(recipe: CalcRecipe, cash: number | null) {
  const limits = recipe.inputs.map(({ item, qty }) => item.limit == null ? null : Math.floor(item.limit / qty));
  const limit = limits.some((n) => n == null) ? null : Math.min(...limits.filter((n): n is number => n != null));
  const cost = recipe.cost + recipe.extraGp;
  const budget = cash == null ? null : cost > 0 ? Math.floor(cash / cost) : null;
  const quantity = limit == null ? null : budget == null ? limit : Math.min(limit, budget);
  return { limit, quantity, limitProfit: quantity == null ? null : quantity * recipe.profit };
}

export function screenSets(items: MarketItem[], patientBuy: boolean, patientSell: boolean, cash: number | null) {
  return calcRecipes(items, patientBuy, patientSell, (recipe) => recipe.category === 'Sets').map((recipe) => {
    const observations = [...recipe.inputs, ...recipe.outputs].map((line) => computeMetrics(line.item, null));
    return {
      ...recipe, ...recipeVolume(recipe), ...setCapacity(recipe, cash),
      action: recipe.name.startsWith('Making ') ? 'make' : 'break',
      confidence: Math.min(...observations.map((item) => item.confidence)),
      lastTrade: observations.some((item) => item.lastTrade == null) ? null : Math.min(...observations.map((item) => item.lastTrade ?? 0)),
    };
  });
}
export type SetOpportunity = ReturnType<typeof screenSets>[number];
