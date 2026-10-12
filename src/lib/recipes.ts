export type Recipe = {
  name: string;
  category: string;
  skill?: string;
  inputs: { name: string; qty: number }[];
  outputs: { name: string; qty: number }[];
};

const unf = (herb: string, lvl: string): Recipe => ({
  name: `Making ${herb} potion (unf)`,
  category: "Herblore",
  skill: `Herblore ${lvl}`,
  inputs: [{ name: herb, qty: 1 }, { name: "Vial of water", qty: 1 }],
  outputs: [{ name: `${herb} potion (unf)`, qty: 1 }],
});

export const RECIPES: Recipe[] = [
  { name: "Making Gilded dragonhide set", category: "Sets", inputs: [{ name: "Gilded d'hide body", qty: 1 }, { name: "Gilded d'hide chaps", qty: 1 }, { name: "Gilded d'hide vambraces", qty: 1 }], outputs: [{ name: "Gilded dragonhide set", qty: 1 }] },
  { name: "Breaking Gilded dragonhide set", category: "Sets", inputs: [{ name: "Gilded dragonhide set", qty: 1 }], outputs: [{ name: "Gilded d'hide body", qty: 1 }, { name: "Gilded d'hide chaps", qty: 1 }, { name: "Gilded d'hide vambraces", qty: 1 }] },
  { name: "Making Rune armour set (lg)", category: "Sets", inputs: [{ name: "Rune full helm", qty: 1 }, { name: "Rune platebody", qty: 1 }, { name: "Rune platelegs", qty: 1 }, { name: "Rune kiteshield", qty: 1 }], outputs: [{ name: "Rune armour set (lg)", qty: 1 }] },
  { name: "Breaking Rune armour set (lg)", category: "Sets", inputs: [{ name: "Rune armour set (lg)", qty: 1 }], outputs: [{ name: "Rune full helm", qty: 1 }, { name: "Rune platebody", qty: 1 }, { name: "Rune platelegs", qty: 1 }, { name: "Rune kiteshield", qty: 1 }] },
  { name: "Making Dragon armour set (lg)", category: "Sets", inputs: [{ name: "Dragon full helm", qty: 1 }, { name: "Dragon platebody", qty: 1 }, { name: "Dragon platelegs", qty: 1 }, { name: "Dragon kiteshield", qty: 1 }], outputs: [{ name: "Dragon armour set (lg)", qty: 1 }] },
  unf("Ranarr", "30"), unf("Toadflax", "34"), unf("Snapdragon", "63"), unf("Torstol", "78"), unf("Kwuarm", "55"), unf("Cadantine", "66"),
  { name: "Super combat potion(4)", category: "Herblore", skill: "Herblore 90", inputs: [{ name: "Torstol", qty: 1 }, { name: "Super attack(4)", qty: 1 }, { name: "Super strength(4)", qty: 1 }, { name: "Super defence(4)", qty: 1 }], outputs: [{ name: "Super combat potion(4)", qty: 1 }] },
  { name: "Smelting Cannonballs", category: "Smithing", skill: "Smithing 35", inputs: [{ name: "Steel bar", qty: 1 }], outputs: [{ name: "Cannonball", qty: 4 }] },
  { name: "Cutting Diamond", category: "Crafting", skill: "Crafting 43", inputs: [{ name: "Uncut diamond", qty: 1 }], outputs: [{ name: "Diamond", qty: 1 }] },
  { name: "Cutting Dragonstone", category: "Crafting", skill: "Crafting 55", inputs: [{ name: "Uncut dragonstone", qty: 1 }], outputs: [{ name: "Dragonstone", qty: 1 }] },
  { name: "Green d'hide body", category: "Crafting", skill: "Crafting 63", inputs: [{ name: "Green dragon leather", qty: 3 }], outputs: [{ name: "Green d'hide body", qty: 1 }] },
  { name: "Black d'hide body", category: "Crafting", skill: "Crafting 84", inputs: [{ name: "Black dragon leather", qty: 3 }], outputs: [{ name: "Black d'hide body", qty: 1 }] },
  { name: "Spinning Bow string", category: "Crafting", skill: "Crafting 10", inputs: [{ name: "Flax", qty: 1 }], outputs: [{ name: "Bow string", qty: 1 }] },
  { name: "Stringing Yew longbow", category: "Fletching", skill: "Fletching 70", inputs: [{ name: "Yew longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Yew longbow", qty: 1 }] },
  { name: "Stringing Magic longbow", category: "Fletching", skill: "Fletching 85", inputs: [{ name: "Magic longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Magic longbow", qty: 1 }] },
  { name: "Cooking Shark", category: "Cooking", skill: "Cooking 80", inputs: [{ name: "Raw shark", qty: 1 }], outputs: [{ name: "Shark", qty: 1 }] },
  { name: "Cooking Anglerfish", category: "Cooking", skill: "Cooking 84", inputs: [{ name: "Raw anglerfish", qty: 1 }], outputs: [{ name: "Anglerfish", qty: 1 }] },
  { name: "Cooking Karambwan", category: "Cooking", skill: "Cooking 30", inputs: [{ name: "Raw karambwan", qty: 1 }], outputs: [{ name: "Cooked karambwan", qty: 1 }] },
];
