import snapshot from './wiki-sets.json';
import type { Recipe } from './recipes';

/** Verified GE clerk exchanges, including the inverse of every set. */
export const SET_RECIPES: Recipe[] = snapshot.sets.flatMap(({ name, components }) => {
  const pieces = components.map((name) => ({ name, qty: 1 }));
  const set = [{ name, qty: 1 }];
  const common = { category: 'Sets', method: 'Grand Exchange clerk', skill: 'No skill requirement', time: 0, source: snapshot.source };
  return [
    { ...common, name: `Making ${name}`, inputs: pieces, outputs: set },
    { ...common, name: `Breaking ${name}`, inputs: set, outputs: pieces },
  ];
});
