import type { CalcLine, CalcRecipe } from "./recipe-calc";

/** Observed trades, not executable orders or a prediction of personal fills. */
export function recipeVolume(recipe: Pick<CalcRecipe, "inputs" | "outputs" | "profit">) {
  const volume = (lines: CalcLine[]) => lines.reduce((sum, line) => sum + line.item.highVol + line.item.lowVol, 0);
  const capacities = [...recipe.inputs, ...recipe.outputs].map((line) =>
    line.qty > 0 ? Math.max(0, line.item.highVol + line.item.lowVol) / line.qty : 0,
  );
  const batches = capacities.length ? Math.floor(Math.min(...capacities)) : 0;
  return { inputVolume: volume(recipe.inputs), outputVolume: volume(recipe.outputs), batches, potential: Math.max(0, recipe.profit) * batches };
}

export function compareDecants(a: Pick<CalcRecipe, "inputs" | "outputs" | "profit">, b: Pick<CalcRecipe, "inputs" | "outputs" | "profit">) {
  return recipeVolume(b).potential - recipeVolume(a).potential || b.profit - a.profit;
}