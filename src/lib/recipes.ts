export type Recipe = {
  name: string;
  category: string;
  /** Required level / NPC or spell requirement, e.g. "Herblore 38" or "Bob Barter (free)". */
  skill?: string;
  /** Approximate seconds per craft action (one craft = the listed inputs → outputs). 0 = instant NPC/GE service. */
  time?: number;
  /** Non-consumed tools or equipment required (kept between crafts). */
  tools?: string[];
  inputs: { name: string; qty: number }[];
  outputs: { name: string; qty: number }[];
  /** Non-GE costs such as coins paid to NPCs or spell casting fees, per craft. */
  extra?: { label: string; gp: number };
};

const unf = (herb: string, lvl: string): Recipe => ({
  name: `Making ${herb} potion (unf)`,
  category: "Herblore",
  skill: `Herblore ${lvl}`,
  time: 1.2,
  inputs: [{ name: herb, qty: 1 }, { name: "Vial of water", qty: 1 }],
  outputs: [{ name: `${herb} potion (unf)`, qty: 1 }],
});

const BAR: Record<string, string> = { Adamant: "Adamantite bar", Rune: "Runite bar" };
const dartTips = (metal: string, lvl: string): Recipe => ({ name: `Smithing ${metal} dart tips`, category: "Smithing", skill: `Smithing ${lvl}`, time: 1.8, tools: ["Hammer"], inputs: [{ name: BAR[metal] ?? `${metal} bar`, qty: 1 }], outputs: [{ name: `${metal} dart tip`, qty: 10 }] });
const darts = (metal: string, lvl: string): Recipe => ({ name: `Fletching ${metal} darts`, category: "Fletching", skill: `Fletching ${lvl}`, time: 1.8, tools: ["Feathers on tips (no extra tool)"], inputs: [{ name: `${metal} dart tip`, qty: 10 }, { name: "Feather", qty: 10 }], outputs: [{ name: `${metal} dart`, qty: 10 }] });
const decant = (pot: string, from: number, to: number): Recipe => {
  const doses = from * to; // lowest common batch
  return { name: `Decanting ${pot}(${from}) → (${to})`, category: "Decanting", skill: "Bob Barter (free)", time: 0, inputs: [{ name: `${pot}(${from})`, qty: doses / from }], outputs: [{ name: `${pot}(${to})`, qty: doses / to }] };
};
const plankMake = (log: string, plank: string, coins: number): Recipe => ({ name: `Plank Make: ${plank}`, category: "Plank Make", skill: "Magic 86 (Lunar)", time: 1.8, inputs: [{ name: log, qty: 1 }, { name: "Astral rune", qty: 2 }, { name: "Nature rune", qty: 1 }], outputs: [{ name: plank, qty: 1 }], extra: { label: "Spell coins", gp: coins } });
const sawmill = (log: string, plank: string, coins: number): Recipe => ({ name: `Sawmill: ${plank}`, category: "Plank Make", skill: "Sawmill operator", time: 0, inputs: [{ name: log, qty: 1 }], outputs: [{ name: plank, qty: 1 }], extra: { label: "Sawmill fee", gp: coins } });
const tan = (hide: string, leather: string, coins: number): Recipe => ({ name: `Tanning ${leather}`, category: "Tanning", skill: "Tanner NPC", time: 0, inputs: [{ name: hide, qty: 1 }], outputs: [{ name: leather, qty: 1 }], extra: { label: "Tanning fee", gp: coins } });
const unfBolts = (gem: string, bolt: string, lvl: string): Recipe => ({ name: `Tipping ${bolt}`, category: "Fletching", skill: `Fletching ${lvl}`, time: 1.8, tools: ["Chisel (for tips already cut)"], inputs: [{ name: `${gem} bolt tips`, qty: 10 }, { name: gem === "Dragonstone" || gem === "Onyx" ? "Runite bolts" : "Adamant bolts", qty: 10 }], outputs: [{ name: bolt, qty: 10 }] });

const balls = (metal: string, bar: string, lvl: string): Recipe => ({ name: `Smelting ${metal} cannonballs`, category: "Smithing", skill: `Smithing ${lvl}`, time: 2.4, tools: ["Ammo mould"], inputs: [{ name: bar, qty: 1 }], outputs: [{ name: `${metal} cannonball`, qty: 4 }] });

export const EXTRA_RECIPES: Recipe[] = [
  balls("Iron", "Iron bar", "15"), balls("Mithril", "Mithril bar", "55"), balls("Adamant", "Adamantite bar", "75"), balls("Rune", "Runite bar", "90"),
  dartTips("Mithril", "54"), dartTips("Adamant", "74"), dartTips("Rune", "89"),
  darts("Mithril", "52"), darts("Adamant", "67"), darts("Rune", "81"),
  decant("Prayer potion", 3, 4), decant("Super restore", 3, 4), decant("Saradomin brew", 3, 4), decant("Stamina potion", 1, 4), decant("Super combat potion", 3, 4), decant("Ranging potion", 3, 4), decant("Prayer potion", 4, 3),
  plankMake("Logs", "Plank", 70), plankMake("Oak logs", "Oak plank", 175), plankMake("Teak logs", "Teak plank", 350), plankMake("Mahogany logs", "Mahogany plank", 1050),
  sawmill("Oak logs", "Oak plank", 250), sawmill("Teak logs", "Teak plank", 500), sawmill("Mahogany logs", "Mahogany plank", 1500),
  tan("Green dragonhide", "Green dragon leather", 20), tan("Blue dragonhide", "Blue dragon leather", 20), tan("Red dragonhide", "Red dragon leather", 20), tan("Black dragonhide", "Black dragon leather", 20),
  unfBolts("Ruby", "Ruby bolts", "63"), unfBolts("Diamond", "Diamond bolts", "65"), unfBolts("Dragonstone", "Dragonstone bolts", "71"),
  { name: "Smelting Steel bar", category: "Smithing", skill: "Smithing 30", time: 2.4, inputs: [{ name: "Iron ore", qty: 1 }, { name: "Coal", qty: 2 }], outputs: [{ name: "Steel bar", qty: 1 }] },
  { name: "Smelting Gold bar", category: "Smithing", skill: "Smithing 40", time: 2.4, inputs: [{ name: "Gold ore", qty: 1 }], outputs: [{ name: "Gold bar", qty: 1 }] },
  { name: "Smelting Runite bar", category: "Smithing", skill: "Smithing 85", time: 2.4, inputs: [{ name: "Runite ore", qty: 1 }, { name: "Coal", qty: 8 }], outputs: [{ name: "Runite bar", qty: 1 }] },
  { name: "Smelting Cannonballs from ore", category: "Smithing", skill: "Smithing 35", time: 4.8, tools: ["Ammo mould"], inputs: [{ name: "Iron ore", qty: 1 }, { name: "Coal", qty: 2 }], outputs: [{ name: "Steel cannonball", qty: 4 }] },
  { name: "Blowing Unpowered orb", category: "Crafting", skill: "Crafting 46", time: 1.8, tools: ["Glassblowing pipe"], inputs: [{ name: "Molten glass", qty: 1 }], outputs: [{ name: "Unpowered orb", qty: 1 }] },
  { name: "Charging Air orb", category: "Magic", skill: "Magic 66", time: 1.8, inputs: [{ name: "Unpowered orb", qty: 1 }, { name: "Cosmic rune", qty: 3 }], outputs: [{ name: "Air orb", qty: 1 }] },
  { name: "Air battlestaff", category: "Crafting", skill: "Crafting 66", time: 1.8, inputs: [{ name: "Battlestaff", qty: 1 }, { name: "Air orb", qty: 1 }], outputs: [{ name: "Air battlestaff", qty: 1 }] },
  { name: "Cooking Monkfish", category: "Cooking", skill: "Cooking 62", time: 1.8, inputs: [{ name: "Raw monkfish", qty: 1 }], outputs: [{ name: "Monkfish", qty: 1 }] },
  { name: "Cooking Manta ray", category: "Cooking", skill: "Cooking 91", time: 1.8, inputs: [{ name: "Raw manta ray", qty: 1 }], outputs: [{ name: "Manta ray", qty: 1 }] },
  { name: "Saradomin brew(3)", category: "Herblore", skill: "Herblore 81", time: 1.2, tools: ["Pestle and mortar"], inputs: [{ name: "Toadflax potion (unf)", qty: 1 }, { name: "Crushed nest", qty: 1 }], outputs: [{ name: "Saradomin brew(3)", qty: 1 }] },
  { name: "Prayer potion(3)", category: "Herblore", skill: "Herblore 38", time: 1.2, inputs: [{ name: "Ranarr potion (unf)", qty: 1 }, { name: "Snape grass", qty: 1 }], outputs: [{ name: "Prayer potion(3)", qty: 1 }] },
  { name: "Super restore(3)", category: "Herblore", skill: "Herblore 63", time: 1.2, inputs: [{ name: "Snapdragon potion (unf)", qty: 1 }, { name: "Red spiders' eggs", qty: 1 }], outputs: [{ name: "Super restore(3)", qty: 1 }] },
];

export const RECIPES: Recipe[] = [
  ...EXTRA_RECIPES,
  { name: "Making Gilded dragonhide set", category: "Sets", time: 0, inputs: [{ name: "Gilded d'hide body", qty: 1 }, { name: "Gilded d'hide chaps", qty: 1 }, { name: "Gilded d'hide vambraces", qty: 1 }], outputs: [{ name: "Gilded dragonhide set", qty: 1 }] },
  { name: "Breaking Gilded dragonhide set", category: "Sets", time: 0, inputs: [{ name: "Gilded dragonhide set", qty: 1 }], outputs: [{ name: "Gilded d'hide body", qty: 1 }, { name: "Gilded d'hide chaps", qty: 1 }, { name: "Gilded d'hide vambraces", qty: 1 }] },
  { name: "Making Rune armour set (lg)", category: "Sets", time: 0, inputs: [{ name: "Rune full helm", qty: 1 }, { name: "Rune platebody", qty: 1 }, { name: "Rune platelegs", qty: 1 }, { name: "Rune kiteshield", qty: 1 }], outputs: [{ name: "Rune armour set (lg)", qty: 1 }] },
  { name: "Breaking Rune armour set (lg)", category: "Sets", time: 0, inputs: [{ name: "Rune armour set (lg)", qty: 1 }], outputs: [{ name: "Rune full helm", qty: 1 }, { name: "Rune platebody", qty: 1 }, { name: "Rune platelegs", qty: 1 }, { name: "Rune kiteshield", qty: 1 }] },
  { name: "Making Dragon armour set (lg)", category: "Sets", time: 0, inputs: [{ name: "Dragon full helm", qty: 1 }, { name: "Dragon platebody", qty: 1 }, { name: "Dragon platelegs", qty: 1 }, { name: "Dragon kiteshield", qty: 1 }], outputs: [{ name: "Dragon armour set (lg)", qty: 1 }] },
  unf("Ranarr", "30"), unf("Toadflax", "34"), unf("Snapdragon", "63"), unf("Torstol", "78"), unf("Kwuarm", "55"), unf("Cadantine", "66"),
  { name: "Super combat potion(4)", category: "Herblore", skill: "Herblore 90", time: 1.8, tools: ["Pestle and mortar"], inputs: [{ name: "Torstol", qty: 1 }, { name: "Super attack(4)", qty: 1 }, { name: "Super strength(4)", qty: 1 }, { name: "Super defence(4)", qty: 1 }], outputs: [{ name: "Super combat potion(4)", qty: 1 }] },
  { name: "Smelting Cannonballs", category: "Smithing", skill: "Smithing 35", time: 2.4, tools: ["Ammo mould"], inputs: [{ name: "Steel bar", qty: 1 }], outputs: [{ name: "Steel cannonball", qty: 4 }] },
  { name: "Cutting Diamond", category: "Crafting", skill: "Crafting 43", time: 1.2, tools: ["Chisel"], inputs: [{ name: "Uncut diamond", qty: 1 }], outputs: [{ name: "Diamond", qty: 1 }] },
  { name: "Cutting Dragonstone", category: "Crafting", skill: "Crafting 55", time: 1.2, tools: ["Chisel"], inputs: [{ name: "Uncut dragonstone", qty: 1 }], outputs: [{ name: "Dragonstone", qty: 1 }] },
  { name: "Green d'hide body", category: "Crafting", skill: "Crafting 63", time: 1.8, tools: ["Needle + thread"], inputs: [{ name: "Green dragon leather", qty: 3 }], outputs: [{ name: "Green d'hide body", qty: 1 }] },
  { name: "Black d'hide body", category: "Crafting", skill: "Crafting 84", time: 1.8, tools: ["Needle + thread"], inputs: [{ name: "Black dragon leather", qty: 3 }], outputs: [{ name: "Black d'hide body", qty: 1 }] },
  { name: "Spinning Bow string", category: "Crafting", skill: "Crafting 10", time: 1.8, tools: ["Spinning wheel (location)"], inputs: [{ name: "Flax", qty: 1 }], outputs: [{ name: "Bow string", qty: 1 }] },
  { name: "Stringing Yew longbow", category: "Fletching", skill: "Fletching 70", time: 1.8, tools: ["Knife (for (u) bows)"], inputs: [{ name: "Yew longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Yew longbow", qty: 1 }] },
  { name: "Stringing Magic longbow", category: "Fletching", skill: "Fletching 85", time: 1.8, tools: ["Knife (for (u) bows)"], inputs: [{ name: "Magic longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Magic longbow", qty: 1 }] },
  { name: "Cooking Shark", category: "Cooking", skill: "Cooking 80", time: 1.8, inputs: [{ name: "Raw shark", qty: 1 }], outputs: [{ name: "Shark", qty: 1 }] },
  { name: "Cooking Anglerfish", category: "Cooking", skill: "Cooking 84", time: 1.8, inputs: [{ name: "Raw anglerfish", qty: 1 }], outputs: [{ name: "Anglerfish", qty: 1 }] },
  { name: "Cooking Karambwan", category: "Cooking", skill: "Cooking 30", time: 1.8, inputs: [{ name: "Raw karambwan", qty: 1 }], outputs: [{ name: "Cooked karambwan", qty: 1 }] },
];
