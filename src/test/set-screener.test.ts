import { describe, expect, it } from 'vitest';
import { RECIPES, recipesForItem } from '@/lib/recipes';
import { screenSets, setCapacity } from '@/lib/set-screener';
import type { MarketItem } from '@/lib/osrs.functions';

const item = (name: string, high: number, low: number, limit: number | null, volume = 100): MarketItem => ({
  id: name.length, name, high, low, limit, highVol: volume, lowVol: 0, members: false,
  icon: '', examine: '', value: 1, highalch: null, lowalch: null, avgHigh: null, avgLow: null,
  highTime: 1, lowTime: 1,
});
const items = [item('Rune armour set (lg)', 12000, 9000, 20),
  ...['Rune full helm', 'Rune platebody', 'Rune platelegs', 'Rune kiteshield'].map((name) => item(name, 3000, 2000, 70))];

describe('Sets opportunities', () => {
  it('includes both making and breaking for every verified set', () => {
    const making = RECIPES.filter((r) => r.category === 'Sets' && r.name.startsWith('Making '));
    expect(making.length).toBe(132);
    for (const recipe of making) {
      const reverse = RECIPES.find((r) => r.name === recipe.name.replace('Making ', 'Breaking '));
      expect(reverse?.inputs).toEqual(recipe.outputs);
      expect(reverse?.outputs).toEqual(recipe.inputs);
    }
    expect(recipesForItem('Torva platebody').some((r) => r.name === 'Breaking Torva armour set')).toBe(true);
  });
  it('uses verified rune legs components and no ore or invented ingredients', () => {
    const r = RECIPES.find((r) => r.name === 'Making Rune armour set (lg)');
    expect(r?.inputs.map((l) => l.name)).toEqual(['Rune full helm', 'Rune platebody', 'Rune platelegs', 'Rune kiteshield']);
  });
  it('deducts 2% GE tax from the set when making and each piece when breaking', () => {
    const results = screenSets(items, true, true, null);
    const making = results.find((r) => r.action === 'make');
    const breaking = results.find((r) => r.action === 'break');
    expect(making?.cost).toBe(8000);
    expect(making?.tax).toBe(240);
    expect(making?.profit).toBe(3760);
    expect(breaking?.cost).toBe(9000);
    expect(breaking?.tax).toBe(240);
    expect(breaking?.profit).toBe(2760);
  });
  it('uses input buy limits, not the output limit, and respects cash-stack sizing', () => {
    const making = screenSets(items, true, true, 24000).find((r) => r.action === 'make');
    expect(making?.limit).toBe(70);
    expect(making?.quantity).toBe(3);
    expect(making?.limitProfit).toBe(11280);
    const breaking = screenSets(items, true, true, null).find((r) => r.action === 'break');
    expect(breaking?.limit).toBe(20);
    if (!making) throw new Error('Missing making recipe');
    expect(setCapacity({ ...making, inputs: making.inputs.map((line) => ({ ...line, qty: 2 })) }, null).limit).toBe(35);
  });
  it('keeps unknown buy limits unknown and never values missing quotes at zero', () => {
    const unknown = screenSets(items.map((i) => ({ ...i, limit: null })), true, true, null);
    expect(unknown[0]?.limit).toBeNull();
    expect(unknown[0]?.limitProfit).toBeNull();
    expect(screenSets(items.map((i) => i.name === 'Rune platebody' ? { ...i, high: null, low: null } : i), true, true, null)).toEqual([]);
  });
  it('recalculates both pricing modes and normalizes volume by the weakest item', () => {
    const instant = screenSets(items, false, false, null);
    expect(instant.find((r) => r.action === 'make')?.profit).toBe(-3180);
    const sparse = screenSets(items.map((i) => i.name === 'Rune platebody' ? { ...i, highVol: 7 } : i), true, true, null);
    expect(sparse[0]?.batches).toBe(7);
    expect(sparse[0]?.inputVolume).toBe(307);
  });
});
