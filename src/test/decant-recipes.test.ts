import { describe, expect, it } from "vitest";
import { RECIPES } from "@/lib/recipes";

// Bob Barter decants every tradeable potion into any dose; each potion must have
// both the 3→4 and 4→3 decant, plus the 1↔4 pairs for stamina and anti-venom+.
const decants = RECIPES.filter((r) => r.category === "Decanting");
const nameOf = (pot: string, from: number, to: number) => `Decanting ${pot}(${from}) → (${to})`;

describe("Decanting recipe coverage", () => {
  it("includes 3→4 and 4→3 decants for every covered potion", () => {
    for (const pot of ["Prayer potion", "Super restore", "Guthix rest", "Armadyl brew", "Menaphite remedy", "Serum 207 ", "Super attack", "Olive oil"]) {
      expect(decants.some((r) => r.name === nameOf(pot, 3, 4)), `${pot} 3→4`).toBe(true);
      expect(decants.some((r) => r.name === nameOf(pot, 4, 3)), `${pot} 4→3`).toBe(true);
    }
  });
  it("covers at least 60 distinct potions including the newer ones", () => {
    const potions = new Set(decants.map((r) => r.name.match(/^Decanting (.+)\(\d\) → /)?.[1]));
    expect(potions.size).toBeGreaterThanOrEqual(60);
    for (const newer of ["Ancient brew", "Armadyl brew", "Extended stamina potion", "Forgotten brew", "Super fishing potion", "Super hunter potion"]) {
      expect(potions.has(newer), newer).toBe(true);
    }
  });
  it("keeps the stamina and anti-venom+ 1↔4 decants", () => {
    for (const pot of ["Stamina potion", "Anti-venom+"]) {
      expect(decants.some((r) => r.name === nameOf(pot, 1, 4)), `${pot} 1→4`).toBe(true);
      expect(decants.some((r) => r.name === nameOf(pot, 4, 1)), `${pot} 4→1`).toBe(true);
    }
  });
  it("keeps dose quantities consistent (doses preserved across the decant)", () => {
    for (const r of decants) {
      const inDose = Number(r.inputs[0]?.name.match(/\((\d)\)$/)?.[1]);
      const outDose = Number(r.outputs[0]?.name.match(/\((\d)\)$/)?.[1]);
      expect((r.inputs[0]?.qty ?? 0) * inDose).toBe((r.outputs[0]?.qty ?? 0) * outDose);
    }
  });
  it("has no duplicate recipe names", () => {
    expect(new Set(decants.map((r) => r.name)).size).toBe(decants.length);
  });
});
