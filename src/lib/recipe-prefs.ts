import { useEffect, useState } from "react";

export type RecipeAlert = { minProfit?: number | undefined; minRoi?: number | undefined };
type Prefs = { favs: string[]; alerts: Record<string, RecipeAlert> };
const KEY = "osrs-recipe-prefs-v1";

/** Favorites + alert thresholds, saved in this browser. Loaded after hydration. */
export function useRecipePrefs() {
  const [prefs, setPrefs] = useState<Prefs>({ favs: [], alerts: {} });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setPrefs({ favs: [], alerts: {}, ...JSON.parse(raw) });
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify(prefs));
  }, [prefs, loaded]);

  const toggleFav = (name: string) =>
    setPrefs((p) => ({ ...p, favs: p.favs.includes(name) ? p.favs.filter((f) => f !== name) : [...p.favs, name] }));
  const setAlert = (name: string, a: RecipeAlert | null) =>
    setPrefs((p) => {
      const alerts = { ...p.alerts };
      if (!a || (a.minProfit == null && a.minRoi == null)) delete alerts[name];
      else alerts[name] = a;
      return { ...p, alerts };
    });
  return { ...prefs, loaded, toggleFav, setAlert };
}

export function alertHit(a: RecipeAlert | undefined, profit: number, roi: number) {
  if (!a) return false;
  if (a.minProfit == null && a.minRoi == null) return false;
  return (a.minProfit == null || profit >= a.minProfit) && (a.minRoi == null || roi >= a.minRoi);
}
