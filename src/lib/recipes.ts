import wikiSnapshot from "./wiki-recipes.json";

export type Recipe = {
  name: string;
  category: string;
  /** Required level / NPC or spell requirement, e.g. "Herblore 38" or "Bob Barter (free)". */
  skill?: string;
  /** Method/location subtitle, e.g. "Anvil", "Blast Furnace". */
  method?: string;
  /** Approximate seconds per craft action (one craft = the listed inputs → outputs). 0 = instant NPC/GE service. */
  time?: number;
  /** Non-consumed tools or equipment required (kept between crafts). */
  tools?: string[];
  inputs: { name: string; qty: number }[];
  outputs: { name: string; qty: number }[];
  /** Non-GE costs such as coins paid to NPCs or spell casting fees, per craft. */
  extra?: { label: string; gp: number };
  source?: string;
  notes?: string;
  members?: boolean;
  /** Conditional output must not enter deterministic profit rankings or alerts. */
  conditional?: boolean;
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
const dartTips = (metal: string, lvl: string): Recipe => ({ name: `Smithing ${metal} dart tips`, category: "Smithing", method: "Anvil", skill: `Smithing ${lvl}`, time: 1.8, tools: ["Hammer"], inputs: [{ name: BAR[metal] ?? `${metal} bar`, qty: 1 }], outputs: [{ name: `${metal} dart tip`, qty: 10 }] });
const darts = (metal: string, lvl: string): Recipe => ({ name: `Fletching ${metal} darts`, category: "Fletching", skill: `Fletching ${lvl}`, time: 1.8, inputs: [{ name: `${metal} dart tip`, qty: 10 }, { name: "Feather", qty: 10 }], outputs: [{ name: `${metal} dart`, qty: 10 }] });
const decant = (pot: string, from: number, to: number): Recipe => {
  const doses = from * to; // lowest common batch
  return { name: `Decanting ${pot}(${from}) → (${to})`, category: "Decanting", skill: "Bob Barter (free)", time: 0, inputs: [{ name: `${pot}(${from})`, qty: doses / from }], outputs: [{ name: `${pot}(${to})`, qty: doses / to }] };
};
/** Every tradeable potion Bob Barter decants (per the wiki's Herblore/Decanting calculator list, plus newer potions). */
const POTIONS: string[] = [
  "Agility potion", "Ancient brew", "Anti-venom", "Anti-venom+", "Antidote+", "Antidote++", "Antifire potion", "Antipoison", "Armadyl brew", "Attack potion",
  "Bastion potion", "Battlemage potion", "Combat potion", "Compost potion", "Defence potion", "Divine bastion potion", "Divine battlemage potion", "Divine magic potion", "Divine ranging potion", "Divine super attack potion",
  "Divine super combat potion", "Divine super defence potion", "Divine super strength potion", "Energy potion", "Extended anti-venom+", "Extended antifire", "Extended stamina potion", "Extended super antifire", "Extreme energy potion", "Fishing potion",
  "Forgotten brew", "Goading potion", "Guthix balance", "Guthix rest", "Hunter potion", "Magic potion", "Menaphite remedy", "Olive oil", "Prayer potion", "Prayer regeneration potion",
  "Ranging potion", "Relicym's balm", "Restore potion", "Sacred oil", "Sanfew serum", "Saradomin brew", "Serum 207 ", "Stamina potion", "Strength potion", "Super antifire potion",
  "Super attack", "Super combat potion", "Super defence", "Super energy", "Super fishing potion", "Super hunter potion", "Super restore", "Super strength", "Superantipoison", "Zamorak brew",
];
const DECANTS: Recipe[] = POTIONS
  .flatMap((p) => [decant(p, 3, 4), decant(p, 4, 3)])
  .concat([decant("Stamina potion", 1, 4), decant("Stamina potion", 4, 1), decant("Anti-venom+", 1, 4), decant("Anti-venom+", 4, 1)]);
const plankMake = (log: string, plank: string, coins: number): Recipe => ({ name: `Plank Make: ${plank}`, category: "Plank Make", skill: "Magic 86 (Lunar)", time: 1.8, inputs: [{ name: log, qty: 1 }, { name: "Astral rune", qty: 2 }, { name: "Nature rune", qty: 1 }], outputs: [{ name: plank, qty: 1 }], extra: { label: "Spell coins", gp: coins } });
const sawmill = (log: string, plank: string, coins: number): Recipe => ({ name: `Sawmill: ${plank}`, category: "Plank Make", skill: "Sawmill operator", time: 0, inputs: [{ name: log, qty: 1 }], outputs: [{ name: plank, qty: 1 }], extra: { label: "Sawmill fee", gp: coins } });
const tan = (hide: string, leather: string, coins: number): Recipe => ({ name: `Tanning ${leather}`, category: "Tanning", skill: "Tanner NPC", time: 0, inputs: [{ name: hide, qty: 1 }], outputs: [{ name: leather, qty: 1 }], extra: { label: "Tanning fee", gp: coins } });
const unfBolts = (gem: string, bolt: string, lvl: string): Recipe => ({ name: `Tipping ${bolt}`, category: "Fletching", skill: `Fletching ${lvl}`, time: 1.8, inputs: [{ name: `${gem} bolt tips`, qty: 10 }, { name: gem === "Dragonstone" || gem === "Onyx" ? "Runite bolts" : "Adamant bolts", qty: 10 }], outputs: [{ name: bolt, qty: 10 }] });

const balls = (metal: string, bar: string, lvl: string): Recipe => ({ name: `Smelting ${metal} cannonballs`, category: "Smithing", skill: `Smithing ${lvl}`, time: 2.4, tools: ["Ammo mould"], inputs: [{ name: bar, qty: 1 }], outputs: [{ name: `${metal} cannonball`, qty: 4 }] });

export const EXTRA_RECIPES: Recipe[] = [
  balls("Iron", "Iron bar", "15"), balls("Mithril", "Mithril bar", "55"), balls("Adamant", "Adamantite bar", "75"), balls("Rune", "Runite bar", "90"),
  dartTips("Mithril", "54"), dartTips("Adamant", "74"), dartTips("Rune", "89"),
  darts("Mithril", "52"), darts("Adamant", "67"), darts("Rune", "81"),
  ...DECANTS,
  plankMake("Logs", "Plank", 70), plankMake("Oak logs", "Oak plank", 175), plankMake("Teak logs", "Teak plank", 350), plankMake("Mahogany logs", "Mahogany plank", 1050),
  sawmill("Oak logs", "Oak plank", 250), sawmill("Teak logs", "Teak plank", 500), sawmill("Mahogany logs", "Mahogany plank", 1500),
  tan("Green dragonhide", "Green dragon leather", 20), tan("Blue dragonhide", "Blue dragon leather", 20), tan("Red dragonhide", "Red dragon leather", 20), tan("Black dragonhide", "Black dragon leather", 20),
  unfBolts("Ruby", "Ruby bolts", "63"), unfBolts("Diamond", "Diamond bolts", "65"), unfBolts("Dragonstone", "Dragonstone bolts", "71"),
  { name: "Smelting Steel bar", category: "Smithing", skill: "Smithing 30", time: 2.4, inputs: [{ name: "Iron ore", qty: 1 }, { name: "Coal", qty: 2 }], outputs: [{ name: "Steel bar", qty: 1 }] },
  { name: "Smelting Gold bar", category: "Smithing", skill: "Smithing 40", time: 2.4, inputs: [{ name: "Gold ore", qty: 1 }], outputs: [{ name: "Gold bar", qty: 1 }] },
  { name: "Smelting Runite bar", category: "Smithing", skill: "Smithing 85", time: 2.4, inputs: [{ name: "Runite ore", qty: 1 }, { name: "Coal", qty: 8 }], outputs: [{ name: "Runite bar", qty: 1 }] },
  { name: "Blowing Unpowered orb", category: "Crafting", skill: "Crafting 46", time: 1.8, tools: ["Glassblowing pipe"], inputs: [{ name: "Molten glass", qty: 1 }], outputs: [{ name: "Unpowered orb", qty: 1 }] },
  { name: "Charging Air orb", category: "Magic", skill: "Magic 66", time: 1.8, inputs: [{ name: "Unpowered orb", qty: 1 }, { name: "Cosmic rune", qty: 3 }], outputs: [{ name: "Air orb", qty: 1 }] },
  { name: "Air battlestaff", category: "Crafting", skill: "Crafting 66", time: 1.8, inputs: [{ name: "Battlestaff", qty: 1 }, { name: "Air orb", qty: 1 }], outputs: [{ name: "Air battlestaff", qty: 1 }] },
  { name: "Cooking Monkfish", category: "Cooking", skill: "Cooking 62", time: 1.8, inputs: [{ name: "Raw monkfish", qty: 1 }], outputs: [{ name: "Monkfish", qty: 1 }] },
  { name: "Cooking Manta ray", category: "Cooking", skill: "Cooking 91", time: 1.8, inputs: [{ name: "Raw manta ray", qty: 1 }], outputs: [{ name: "Manta ray", qty: 1 }] },
  { name: "Saradomin brew(3)", category: "Herblore", skill: "Herblore 81", time: 1.2, tools: ["Pestle and mortar"], inputs: [{ name: "Toadflax potion (unf)", qty: 1 }, { name: "Crushed nest", qty: 1 }], outputs: [{ name: "Saradomin brew(3)", qty: 1 }] },
  { name: "Prayer potion(3)", category: "Herblore", skill: "Herblore 38", time: 1.2, inputs: [{ name: "Ranarr potion (unf)", qty: 1 }, { name: "Snape grass", qty: 1 }], outputs: [{ name: "Prayer potion(3)", qty: 1 }] },
  { name: "Super restore(3)", category: "Herblore", skill: "Herblore 63", time: 1.2, inputs: [{ name: "Snapdragon potion (unf)", qty: 1 }, { name: "Red spiders' eggs", qty: 1 }], outputs: [{ name: "Super restore(3)", qty: 1 }] },
];

const METALS: [string, string, number][] = [["Bronze", "Bronze bar", 1], ["Iron", "Iron bar", 15], ["Steel", "Steel bar", 30], ["Mithril", "Mithril bar", 50], ["Adamant", "Adamantite bar", 70], ["Rune", "Runite bar", 85]];
const SMITH: [string, number, number, number?][] = [
  ["dagger", 1, 0], ["sword", 1, 4], ["scimitar", 2, 5], ["longsword", 2, 6], ["med helm", 1, 3], ["full helm", 2, 7], ["sq shield", 2, 8], ["warhammer", 3, 9], ["battleaxe", 3, 10], ["chainbody", 3, 11], ["kiteshield", 3, 12], ["claws", 2, 13], ["2h sword", 3, 14], ["platelegs", 3, 16], ["plateskirt", 3, 16], ["platebody", 5, 18],
  ["nails", 1, 4, 15], ["dart tip", 1, 4, 10], ["arrowtips", 1, 5, 15], ["knife", 1, 7, 5],
];
const SMITHING: Recipe[] = METALS.flatMap(([m, bar, base]) => SMITH.filter(([p]) => !(p === "dart tip" && ["Mithril", "Adamant", "Rune"].includes(m))).map(([piece, bars, off, out]) => ({
  name: `Smithing ${m} ${piece}`, category: "Smithing", method: "Anvil", skill: `Smithing ${Math.min(99, base + off + (m === "Rune" && bars >= 3 ? 1 : 0))}`, time: 2.4 * bars, tools: ["Hammer"],
  inputs: [{ name: bar, qty: bars }], outputs: [{ name: `${m} ${piece}`, qty: out ?? 1 }],
})));
const LIMBS: Recipe[] = METALS.map(([m, bar, base]) => ({ name: `Smithing ${m === "Adamant" ? "Adamantite" : m === "Rune" ? "Runite" : m} limbs`, category: "Smithing", method: "Anvil", skill: `Smithing ${base + 6}`, time: 2.4, tools: ["Hammer"], inputs: [{ name: bar, qty: 1 }], outputs: [{ name: `${m === "Adamant" ? "Adamantite" : m === "Rune" ? "Runite" : m} limbs`, qty: 1 }] }));
const BARS: [string, string, number, number, number][] = [["Iron", "Iron ore", 0, 15, 0], ["Steel", "Iron ore", 2, 30, 1], ["Mithril", "Mithril ore", 4, 50, 2], ["Adamantite", "Adamantite ore", 6, 70, 3], ["Runite", "Runite ore", 8, 85, 4]];
const SMELT: Recipe[] = BARS.flatMap(([b, ore, coal, lvl]) => [
  { name: `Making ${b} bar`, category: "Blast Furnace", method: "Blast Furnace", skill: `Smithing ${lvl}`, time: 1.2, inputs: [{ name: ore, qty: 1 }, ...(coal ? [{ name: "Coal", qty: coal / 2 }] : [])], outputs: [{ name: `${b} bar`, qty: 1 }], extra: { label: "Blast Furnace fee (amortised)", gp: 18 } },
  { name: `Making ${b} bar (Normal furnace)`, category: "Smithing", method: "Furnace", skill: `Smithing ${lvl}`, time: 2.4, inputs: [{ name: ore, qty: 1 }, ...(coal ? [{ name: "Coal", qty: coal }] : [])], outputs: [{ name: `${b} bar`, qty: 1 }] },
  { name: `Making ${b} bar (Superheat)`, category: "Magic", method: "Superheat Item", skill: `Smithing ${lvl} + Magic 43`, time: 1.8, inputs: [{ name: ore, qty: 1 }, ...(coal ? [{ name: "Coal", qty: coal }] : []), { name: "Nature rune", qty: 1 }, { name: "Fire rune", qty: 4 }], outputs: [{ name: `${b} bar`, qty: 1 }] },
]);
const FLETCH: Recipe[] = [
  { name: "Fletching Atlatl dart tips", category: "Fletching", method: "Knife", skill: "Fletching 74", time: 1.8, tools: ["Knife"], inputs: [{ name: "Broken antler", qty: 1 }], outputs: [{ name: "Atlatl dart tips", qty: 100 }] },
  { name: "Fletching Atlatl darts", category: "Fletching", skill: "Fletching 74", time: 1.2, inputs: [{ name: "Atlatl dart tips", qty: 20 }, { name: "Headless atlatl dart", qty: 20 }], outputs: [{ name: "Atlatl dart", qty: 20 }] },
  { name: "Fletching Headless arrows", category: "Fletching", skill: "Fletching 1", time: 1.8, inputs: [{ name: "Arrow shaft", qty: 15 }, { name: "Feather", qty: 15 }], outputs: [{ name: "Headless arrow", qty: 15 }] },
  ...([["Bronze", 1], ["Iron", 15], ["Steel", 30], ["Mithril", 45], ["Adamant", 60], ["Rune", 75], ["Amethyst", 82], ["Dragon", 90]] as [string, number][]).map(([m, l]) => ({ name: `Fletching ${m} arrows`, category: "Fletching", skill: `Fletching ${l}`, time: 1.8, inputs: [{ name: `${m} arrowtips`, qty: 15 }, { name: "Headless arrow", qty: 15 }], outputs: [{ name: `${m} arrow`, qty: 15 }] })),
  ...([["Oak", "Oak logs", 25], ["Willow", "Willow logs", 40], ["Maple", "Maple logs", 55], ["Yew", "Yew logs", 70], ["Magic", "Magic logs", 85]] as [string, string, number][]).flatMap(([w, log, l]) => [
    { name: `Cutting ${w} longbow (u)`, category: "Fletching", method: "Knife", skill: `Fletching ${l}`, time: 1.8, tools: ["Knife"], inputs: [{ name: log, qty: 1 }], outputs: [{ name: `${w} longbow (u)`, qty: 1 }] },
    { name: `Cutting ${w} shortbow (u)`, category: "Fletching", method: "Knife", skill: `Fletching ${l - 5}`, time: 1.8, tools: ["Knife"], inputs: [{ name: log, qty: 1 }], outputs: [{ name: `${w} shortbow (u)`, qty: 1 }] },
    { name: `Stringing ${w} shortbow`, category: "Fletching", skill: `Fletching ${l - 5}`, time: 1.8, inputs: [{ name: `${w} shortbow (u)`, qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: `${w} shortbow`, qty: 1 }] },
  ]),
];
const MORE: Recipe[] = [
  ...([["Oak", "Mithril bar", "Barbarian anvil", 55], ["Willow", "Adamantite bar", "Barbarian anvil", 75], ["Yew", "Runite bar", "Barbarian anvil", 90]] as [string, string, string, number][]).flatMap(([log, bar, meth, l]) => {
    const m = bar === "Mithril bar" ? "Mithril" : bar === "Adamantite bar" ? "Adamant" : "Rune";
    return [`${m} hasta`, `${m} spear`].map((o) => ({ name: `Making ${o}`, category: "Smithing", method: meth, skill: `Smithing ${l}`, time: 2.4, tools: ["Hammer"], inputs: [{ name: bar, qty: 1 }, { name: `${log} logs`, qty: 1 }], outputs: [{ name: o, qty: 1 }] }));
  }),
  ...(["Ranarr weed", "Toadflax", "Snapdragon", "Torstol", "Kwuarm", "Cadantine", "Irit leaf", "Avantoe", "Lantadyme", "Dwarf weed"]).map((h) => ({ name: `Cleaning Grimy ${h.toLowerCase()}`, category: "Herblore", skill: "Herblore", time: 0.6, inputs: [{ name: `Grimy ${h.toLowerCase()}`, qty: 1 }], outputs: [{ name: h, qty: 1 }] })),
  { name: "Super attack(3)", category: "Herblore", skill: "Herblore 45", time: 1.2, inputs: [{ name: "Irit potion (unf)", qty: 1 }, { name: "Eye of newt", qty: 1 }], outputs: [{ name: "Super attack(3)", qty: 1 }] },
  { name: "Super strength(3)", category: "Herblore", skill: "Herblore 55", time: 1.2, inputs: [{ name: "Kwuarm potion (unf)", qty: 1 }, { name: "Limpwurt root", qty: 1 }], outputs: [{ name: "Super strength(3)", qty: 1 }] },
  { name: "Ranging potion(3)", category: "Herblore", skill: "Herblore 72", time: 1.2, inputs: [{ name: "Dwarf weed potion (unf)", qty: 1 }, { name: "Wine of zamorak", qty: 1 }], outputs: [{ name: "Ranging potion(3)", qty: 1 }] },
  { name: "Cutting Ruby", category: "Crafting", skill: "Crafting 34", time: 1.2, tools: ["Chisel"], inputs: [{ name: "Uncut ruby", qty: 1 }], outputs: [{ name: "Ruby", qty: 1 }] },
  { name: "Cutting Emerald", category: "Crafting", skill: "Crafting 27", time: 1.2, tools: ["Chisel"], inputs: [{ name: "Uncut emerald", qty: 1 }], outputs: [{ name: "Emerald", qty: 1 }] },
  { name: "Cooking Lobster", category: "Cooking", skill: "Cooking 40", time: 1.8, inputs: [{ name: "Raw lobster", qty: 1 }], outputs: [{ name: "Lobster", qty: 1 }] },
  { name: "Cooking Swordfish", category: "Cooking", skill: "Cooking 45", time: 1.8, inputs: [{ name: "Raw swordfish", qty: 1 }], outputs: [{ name: "Swordfish", qty: 1 }] },
  { name: "Cooking Dark crab", category: "Cooking", skill: "Cooking 90", time: 1.8, inputs: [{ name: "Raw dark crab", qty: 1 }], outputs: [{ name: "Dark crab", qty: 1 }] },
];

const LEGACY_RECIPES: Recipe[] = [
  ...EXTRA_RECIPES.filter((r) => !/^Smelting (Steel|Runite) bar$|^Smithing (Mithril|Adamant|Rune) dart tips$/.test(r.name)),
  ...SMITHING, ...LIMBS, ...SMELT, ...FLETCH, ...MORE,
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
  { name: "Stringing Yew longbow", category: "Fletching", skill: "Fletching 70", time: 1.8, inputs: [{ name: "Yew longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Yew longbow", qty: 1 }] },
  { name: "Stringing Magic longbow", category: "Fletching", skill: "Fletching 85", time: 1.8, inputs: [{ name: "Magic longbow (u)", qty: 1 }, { name: "Bow string", qty: 1 }], outputs: [{ name: "Magic longbow", qty: 1 }] },
  { name: "Cooking Shark", category: "Cooking", skill: "Cooking 80", time: 1.8, inputs: [{ name: "Raw shark", qty: 1 }], outputs: [{ name: "Shark", qty: 1 }] },
  { name: "Cooking Anglerfish", category: "Cooking", skill: "Cooking 84", time: 1.8, inputs: [{ name: "Raw anglerfish", qty: 1 }], outputs: [{ name: "Anglerfish", qty: 1 }] },
  { name: "Cooking Karambwan", category: "Cooking", skill: "Cooking 30", time: 1.8, inputs: [{ name: "Raw karambwan", qty: 1 }], outputs: [{ name: "Cooked karambwan", qty: 1 }] },
];

const lineKey = (lines: Recipe["inputs"]) => lines.map((line) => `${line.name.toLowerCase()}:${line.qty}`).sort().join("|");
const methodKey = (method?: string) => (method ?? "").toLowerCase().replace("normal furnace", "furnace").replace("superheat item", "superheat");
const importedRecipes: Recipe[] = wikiSnapshot.recipes.map((raw) => {
  const recipe: Recipe = { ...raw };
  // Keep established labels where the method and output match, but take facts
  // from the Wiki, never the old ingredient/level arithmetic.
  const candidates = LEGACY_RECIPES.filter((old) => old.category !== "Decanting" && old.category !== "Sets" && lineKey(old.outputs) === lineKey(recipe.outputs));
  const legacy = candidates.find((old) => methodKey(old.method) === methodKey(recipe.method))
    ?? candidates.find((old) => lineKey(old.inputs) === lineKey(recipe.inputs) && !recipe.method);
  if (legacy) recipe.name = legacy.name;
  if (recipe.outputs[0]?.name === "Atlatl dart tips") recipe.name = "Fletching Atlatl dart tips";
  if (recipe.outputs[0]?.name === "Atlatl dart") recipe.name = "Fletching Atlatl darts";
  if (recipe.method === "Blast Furnace") {
    // Explicit estimate: official worlds cost 20 gp/s at 1.2 s per bar.
    recipe.category = "Blast Furnace";
    recipe.time = 1.2;
    recipe.extra = { label: "Blast Furnace fee (estimated)", gp: 24 };
    recipe.notes = `${recipe.notes ? recipe.notes + " · " : ""}Official-world estimate at 3,000 bars/hour; below Smithing 60 add 2,500 gp per 10 minutes. Start The Giant Dwarf.`;
    const level = Number(recipe.skill?.match(/Smithing (\d+)/)?.[1]);
    if (level < 60) recipe.extra.gp = 29;
  }
  return recipe;
});

const labels = new Set<string>();
export const RECIPES: Recipe[] = [
  ...LEGACY_RECIPES.filter((recipe) => recipe.category === "Decanting" || recipe.category === "Sets").map((recipe) => ({ ...recipe, source: `https://oldschool.runescape.wiki/w/${encodeURIComponent(recipe.category === "Decanting" ? "Bob_Barter_(herbs)" : recipe.outputs[0]?.name.replaceAll(" ", "_") ?? "Item_sets")}` })),
  ...importedRecipes,
].map((recipe) => {
  let name = recipe.name;
  let variant = 2;
  while (labels.has(name)) name = `${recipe.name} — variant ${variant++}`;
  labels.add(name);
  return { ...recipe, name };
});

/** Structural discovery is independent of whether any current GE quote exists. */
export function recipesForItem(name: string) {
  const key = name.toLowerCase();
  return RECIPES.filter((recipe) => [...recipe.inputs, ...recipe.outputs].some((line) => line.name.toLowerCase() === key));
}
