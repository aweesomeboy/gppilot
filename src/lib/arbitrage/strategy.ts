import { geTax } from "./pattern";

export const TRADING_PROFILE_KEY = "time-arbitrage-profile-v1";
export const PAPER_JOURNAL_KEY = "time-arbitrage-paper-journal-v1";
export const TRADE_PLAN_KEY = "time-arbitrage-manual-plans-v1";
export const ALERT_COOLDOWN_KEY = "time-arbitrage-alert-cooldowns-v1";
export const BUY_LIMIT_WINDOW_MS = 4 * 60 * 60 * 1000;

export type StrategyMode = "quick" | "limit" | "swing";

export type TradingProfile = {
  bankrollGp: number;
  maxPositionPct: number;
  slots: number;
  maxHoldHours: number;
  volumeSharePct: number;
  mode: StrategyMode;
};

export const DEFAULT_TRADING_PROFILE: TradingProfile = {
  bankrollGp: 0,
  maxPositionPct: 10,
  slots: 1,
  maxHoldHours: 72,
  volumeSharePct: 1,
  mode: "quick",
};

export type PaperFill = {
  side: "buy" | "sell";
  price: number;
  quantity: number;
  at: number;
};

export type PaperTrade = {
  id: string;
  itemId: number;
  itemName: string;
  capturedAt: number;
  mode: StrategyMode;
  signal: {
    buyGp: number;
    sellGp: number;
    netGp: number;
    netRoi: number;
    holdHours: number;
    confidence: number;
    buyLimit: number | null;
  };
  buyOffer: { price: number; quantity: number; placedAt: number | null };
  sellOffer: { price: number; quantity: number; placedAt: number | null };
  firstBuyFillAt: number | null;
  fills: PaperFill[];
};

export type ManualTradePlan = {
  id: string;
  itemId: number;
  itemName: string;
  createdAt: number;
  expiresAt: number;
  entryLowGp: number;
  entryHighGp: number;
  sellTargetGp: number;
  invalidationGp: number;
  quantity: number;
  evidence: {
    netRoi: number;
    confidenceScore: number;
    holdoutCount: number;
    worstNetRoi: number | null;
  };
};

export type StrategyCycle = {
  itemId: number;
  itemName: string;
  buyLimit: number;
  buyAt: number;
  sellAt: number;
  buyGp: number;
  sellGp: number;
  buyVolume: number;
  sellVolume: number;
};

export type PortfolioBacktest = {
  startingBankGp: number;
  finalBankGp: number;
  netGp: number;
  netRoi: number;
  trades: number;
  wins: number;
  winPct: number;
  skippedNoSlot: number;
  skippedDuplicateItem: number;
  skippedBudget: number;
  skippedVolume: number;
  slotHours: number;
  netGpPerSlotHour: number | null;
  realizedMaxDrawdownGp: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function validMode(value: unknown): value is StrategyMode {
  return value === "quick" || value === "limit" || value === "swing";
}

export function isStrategyHoldAllowed(mode: StrategyMode, maxHoldHours: number, holdHours: number) {
  if (
    !Number.isFinite(maxHoldHours) ||
    !Number.isFinite(holdHours) ||
    holdHours <= 0 ||
    holdHours > maxHoldHours
  )
    return false;
  if (mode === "quick") return holdHours <= 12;
  if (mode === "limit") return holdHours > 12 && holdHours <= 24;
  return holdHours > 24;
}

function isValidTradingProfile(value: unknown): value is TradingProfile {
  if (!isRecord(value)) return false;
  return (
    finiteInRange(value["bankrollGp"], 0, Number.MAX_SAFE_INTEGER) &&
    Number.isSafeInteger(value["bankrollGp"]) &&
    finiteInRange(value["maxPositionPct"], 1, 100) &&
    Number.isInteger(value["slots"]) &&
    finiteInRange(value["slots"], 1, 8) &&
    Number.isInteger(value["maxHoldHours"]) &&
    finiteInRange(value["maxHoldHours"], 1, 72) &&
    finiteInRange(value["volumeSharePct"], 0.1, 100) &&
    validMode(value["mode"])
  );
}

export function parseTradingProfile(raw: string | null): TradingProfile | null {
  if (raw == null) return DEFAULT_TRADING_PROFILE;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    const { bankrollGp, maxPositionPct, slots, maxHoldHours, volumeSharePct, mode } = value;
    const profile = { bankrollGp, maxPositionPct, slots, maxHoldHours, volumeSharePct, mode };
    return isValidTradingProfile(profile) ? profile : null;
  } catch {
    return null;
  }
}

export function sizePosition(
  profile: TradingProfile,
  buyGp: number,
  buyLimit: number | null,
  netGpPerItem: number,
  holdHours: number,
  observedVolume: number | null,
) {
  if (
    !isValidTradingProfile(profile) ||
    profile.bankrollGp <= 0 ||
    !Number.isFinite(buyGp) ||
    buyGp <= 0 ||
    !Number.isFinite(netGpPerItem) ||
    !Number.isFinite(holdHours) ||
    holdHours <= 0 ||
    observedVolume == null ||
    !Number.isFinite(observedVolume) ||
    observedVolume < 0
  )
    return null;
  const maxPositionGp = Math.floor((profile.bankrollGp * profile.maxPositionPct) / 100);
  const budgetQuantity = Math.floor(maxPositionGp / buyGp);
  if (budgetQuantity < 1 || buyLimit == null) return null;
  const volumeQuantity = Math.floor((observedVolume * profile.volumeSharePct) / 100);
  const quantity = Math.min(budgetQuantity, Math.floor(buyLimit), volumeQuantity);
  if (quantity < 1) return null;
  const costGp = quantity * buyGp;
  const modeledNetGp = quantity * netGpPerItem;
  return {
    maxPositionGp,
    quantity,
    costGp,
    modeledNetGp,
    modeledNetGpPerSlotHour: modeledNetGp / holdHours,
  };
}

export function createPaperTrade(
  input: Omit<
    PaperTrade,
    "id" | "capturedAt" | "buyOffer" | "sellOffer" | "firstBuyFillAt" | "fills"
  >,
  now = Date.now(),
): PaperTrade {
  return {
    ...input,
    id: `${input.itemId}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: now,
    buyOffer: {
      price: Math.max(1, Math.round(input.signal.buyGp)),
      quantity: input.signal.buyLimit ?? 1,
      placedAt: null,
    },
    sellOffer: {
      price: Math.max(1, Math.round(input.signal.sellGp)),
      quantity: input.signal.buyLimit ?? 1,
      placedAt: null,
    },
    firstBuyFillAt: null,
    fills: [],
  };
}

export function createManualTradePlan(
  input: Omit<ManualTradePlan, "id" | "createdAt">,
  now = Date.now(),
): ManualTradePlan {
  if (
    !Number.isSafeInteger(input.itemId) ||
    input.itemId <= 0 ||
    typeof input.itemName !== "string" ||
    input.itemName.trim().length === 0 ||
    !finiteInRange(input.entryLowGp, 1, Number.MAX_SAFE_INTEGER) ||
    !finiteInRange(input.entryHighGp, input.entryLowGp, Number.MAX_SAFE_INTEGER) ||
    !finiteInRange(input.sellTargetGp, 1, Number.MAX_SAFE_INTEGER) ||
    !finiteInRange(input.invalidationGp, 1, Number.MAX_SAFE_INTEGER) ||
    !Number.isSafeInteger(input.quantity) ||
    input.quantity < 1 ||
    !(
      Number.isSafeInteger(input.expiresAt) &&
      input.expiresAt > now &&
      input.expiresAt <= Number.MAX_SAFE_INTEGER
    )
  )
    throw new RangeError("Trade plan fields must be valid and the plan must have a future expiry.");
  return {
    ...input,
    id: `${input.itemId}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
  };
}

function isManualTradePlan(value: unknown): value is ManualTradePlan {
  if (!isRecord(value) || !isRecord(value["evidence"])) return false;
  const evidence = value["evidence"];
  return (
    typeof value["id"] === "string" &&
    Number.isSafeInteger(value["itemId"]) &&
    finiteInRange(value["itemId"], 1, Number.MAX_SAFE_INTEGER) &&
    typeof value["itemName"] === "string" &&
    value["itemName"].length > 0 &&
    finiteInRange(value["createdAt"], 0, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["expiresAt"], 0, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["entryLowGp"], 1, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["entryHighGp"], 1, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["sellTargetGp"], 1, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["invalidationGp"], 1, Number.MAX_SAFE_INTEGER) &&
    Number.isSafeInteger(value["quantity"]) &&
    finiteInRange(value["quantity"], 1, Number.MAX_SAFE_INTEGER) &&
    Number.isFinite(evidence["netRoi"]) &&
    Number.isFinite(evidence["confidenceScore"]) &&
    typeof evidence["holdoutCount"] === "number" &&
    Number.isSafeInteger(evidence["holdoutCount"]) &&
    evidence["holdoutCount"] >= 0 &&
    (evidence["worstNetRoi"] === null || Number.isFinite(evidence["worstNetRoi"]))
  );
}

export function parseManualTradePlans(raw: string | null): ManualTradePlan[] | null {
  if (raw == null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every(isManualTradePlan) ? value : null;
  } catch {
    return null;
  }
}

export function parseAlertCooldowns(raw: string | null): Map<string, number> {
  if (!raw) return new Map();
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return new Map();
    return new Map(
      Object.entries(value)
        .filter(
          (entry) =>
            typeof entry[1] === "number" && finiteInRange(entry[1], 0, Number.MAX_SAFE_INTEGER),
        )
        .map(([key, until]) => [key, until as number]),
    );
  } catch {
    return new Map();
  }
}

function isPaperFill(value: unknown): value is PaperFill {
  if (!isRecord(value)) return false;
  return (
    (value["side"] === "buy" || value["side"] === "sell") &&
    Number.isSafeInteger(value["price"]) &&
    finiteInRange(value["price"], 1, Number.MAX_SAFE_INTEGER) &&
    Number.isSafeInteger(value["quantity"]) &&
    finiteInRange(value["quantity"], 1, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(value["at"], 0, Number.MAX_SAFE_INTEGER)
  );
}

function isOffer(value: unknown): value is PaperTrade["buyOffer"] {
  if (!isRecord(value)) return false;
  return (
    Number.isSafeInteger(value["price"]) &&
    finiteInRange(value["price"], 1, Number.MAX_SAFE_INTEGER) &&
    Number.isSafeInteger(value["quantity"]) &&
    finiteInRange(value["quantity"], 1, Number.MAX_SAFE_INTEGER) &&
    (value["placedAt"] === null || finiteInRange(value["placedAt"], 0, Number.MAX_SAFE_INTEGER))
  );
}

function isPaperTrade(value: unknown): value is PaperTrade {
  if (!isRecord(value)) return false;
  const signal = value["signal"];
  const buyOffer = value["buyOffer"];
  const sellOffer = value["sellOffer"];
  const fills = value["fills"];
  if (!isRecord(signal) || !isOffer(buyOffer) || !isOffer(sellOffer) || !Array.isArray(fills))
    return false;
  const parsedFills = fills.filter(isPaperFill);
  if (parsedFills.length !== fills.length) return false;
  const itemName = value["itemName"];
  const firstBuyFillAt = value["firstBuyFillAt"];
  return (
    typeof value["id"] === "string" &&
    Number.isSafeInteger(value["itemId"]) &&
    finiteInRange(value["itemId"], 1, Number.MAX_SAFE_INTEGER) &&
    typeof itemName === "string" &&
    itemName.length > 0 &&
    finiteInRange(value["capturedAt"], 0, Number.MAX_SAFE_INTEGER) &&
    validMode(value["mode"]) &&
    finiteInRange(signal["buyGp"], 0, Number.MAX_SAFE_INTEGER) &&
    finiteInRange(signal["sellGp"], 0, Number.MAX_SAFE_INTEGER) &&
    Number.isFinite(signal["netGp"]) &&
    Number.isFinite(signal["netRoi"]) &&
    finiteInRange(signal["holdHours"], 0, 72) &&
    finiteInRange(signal["confidence"], 0, 100) &&
    (signal["buyLimit"] === null ||
      finiteInRange(signal["buyLimit"], 1, Number.MAX_SAFE_INTEGER)) &&
    totalFilled(parsedFills, "buy") <= buyOffer.quantity &&
    totalFilled(parsedFills, "sell") <= sellOffer.quantity &&
    (firstBuyFillAt === null || finiteInRange(firstBuyFillAt, 0, Number.MAX_SAFE_INTEGER)) &&
    validPaperFillSequence(parsedFills)
  );
}

export function parsePaperTrades(raw: string | null): PaperTrade[] | null {
  if (raw == null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every(isPaperTrade) ? value : null;
  } catch {
    return null;
  }
}

function totalFilled(fills: PaperFill[], side: PaperFill["side"]) {
  return fills.filter((fill) => fill.side === side).reduce((sum, fill) => sum + fill.quantity, 0);
}

function validPaperFillSequence(fills: PaperFill[]) {
  let available = 0;
  for (const fill of fills) {
    if (fill.side === "buy") available += fill.quantity;
    else if (fill.quantity > available) return false;
    else available -= fill.quantity;
  }
  return true;
}

export function addPaperFill(trade: PaperTrade, fill: PaperFill): PaperTrade {
  if (!isPaperFill(fill)) throw new RangeError("Fill price, quantity, and time must be valid.");
  const offer = fill.side === "buy" ? trade.buyOffer : trade.sellOffer;
  if (totalFilled(trade.fills, fill.side) + fill.quantity > offer.quantity)
    throw new RangeError("Recorded paper fills cannot exceed the planned offer quantity.");
  if (
    fill.side === "sell" &&
    fill.quantity > totalFilled(trade.fills, "buy") - totalFilled(trade.fills, "sell")
  )
    throw new RangeError("Paper sell fills cannot exceed the recorded buy fills.");
  return {
    ...trade,
    firstBuyFillAt: fill.side === "buy" ? (trade.firstBuyFillAt ?? fill.at) : trade.firstBuyFillAt,
    fills: [...trade.fills, fill],
  };
}

export function updatePaperOffer(
  trade: PaperTrade,
  side: PaperFill["side"],
  price: number,
  quantity: number,
  now = Date.now(),
): PaperTrade {
  const filled = totalFilled(trade.fills, side);
  if (
    !Number.isSafeInteger(price) ||
    !finiteInRange(price, 1, Number.MAX_SAFE_INTEGER) ||
    !Number.isSafeInteger(quantity) ||
    quantity < filled ||
    !finiteInRange(now, 0, Number.MAX_SAFE_INTEGER) ||
    (side === "sell" && quantity > totalFilled(trade.fills, "buy"))
  )
    throw new RangeError(
      "Offer price and quantity must be valid, cover existing fills, and not exceed owned items.",
    );
  return {
    ...trade,
    [side === "buy" ? "buyOffer" : "sellOffer"]: { price, quantity, placedAt: now },
  };
}

export function paperTradeTotals(trade: PaperTrade) {
  const buyQuantity = totalFilled(trade.fills, "buy");
  const sellQuantity = totalFilled(trade.fills, "sell");
  const buyCostGp = trade.fills
    .filter((fill) => fill.side === "buy")
    .reduce((sum, fill) => sum + fill.price * fill.quantity, 0);
  const averageBuyGp = buyQuantity ? buyCostGp / buyQuantity : null;
  const buyLots: Array<{ price: number; quantity: number }> = [];
  let realizedNetGp = 0;
  let realizedQuantity = 0;
  for (const fill of trade.fills) {
    if (fill.side === "buy") {
      buyLots.push({ price: fill.price, quantity: fill.quantity });
      continue;
    }
    let remaining = fill.quantity;
    const sellNetPerItem = fill.price - geTax(trade.itemName, fill.price);
    while (remaining > 0) {
      const lot = buyLots[0];
      if (!lot) break;
      const matched = Math.min(remaining, lot.quantity);
      realizedNetGp += (sellNetPerItem - lot.price) * matched;
      realizedQuantity += matched;
      remaining -= matched;
      lot.quantity -= matched;
      if (lot.quantity === 0) buyLots.shift();
    }
  }
  return {
    buyQuantity,
    sellQuantity,
    openQuantity: Math.max(0, buyQuantity - sellQuantity),
    averageBuyGp,
    realizedNetGp: realizedQuantity ? realizedNetGp : null,
    buyLimitResetAt:
      trade.firstBuyFillAt == null ? null : trade.firstBuyFillAt + BUY_LIMIT_WINDOW_MS,
  };
}

export function simulatePortfolioBacktest(
  cycles: StrategyCycle[],
  profile: TradingProfile,
): PortfolioBacktest | null {
  if (!isValidTradingProfile(profile) || profile.bankrollGp <= 0) return null;
  const sorted = [...cycles]
    .filter(
      (cycle) =>
        Number.isSafeInteger(cycle.itemId) &&
        Number.isFinite(cycle.buyAt) &&
        Number.isFinite(cycle.sellAt) &&
        cycle.sellAt > cycle.buyAt &&
        Number.isFinite(cycle.buyGp) &&
        cycle.buyGp > 0 &&
        Number.isFinite(cycle.sellGp) &&
        cycle.sellGp > 0 &&
        Number.isFinite(cycle.buyVolume) &&
        cycle.buyVolume >= 0 &&
        Number.isFinite(cycle.sellVolume) &&
        cycle.sellVolume >= 0 &&
        Number.isFinite(cycle.buyLimit) &&
        cycle.buyLimit >= 0,
    )
    .sort((a, b) => a.buyAt - b.buyAt);
  let cash = profile.bankrollGp;
  let wins = 0;
  let accepted = 0;
  let skippedNoSlot = 0;
  let skippedDuplicateItem = 0;
  let skippedBudget = 0;
  let skippedVolume = 0;
  let slotHours = 0;
  let realizedProfit = 0;
  let peakEquity = profile.bankrollGp;
  let realizedMaxDrawdownGp = 0;
  const active: Array<{
    itemId: number;
    sellAt: number;
    costGp: number;
    proceedsGp: number;
    netGp: number;
    holdHours: number;
  }> = [];
  const closeDue = (at: number) => {
    active.sort((a, b) => a.sellAt - b.sellAt);
    while (active[0] && active[0].sellAt <= at) {
      const position = active.shift()!;
      cash += position.proceedsGp;
      realizedProfit += position.netGp;
      if (position.netGp > 0) wins++;
      const equity = cash + active.reduce((sum, current) => sum + current.costGp, 0);
      peakEquity = Math.max(peakEquity, equity);
      realizedMaxDrawdownGp = Math.max(realizedMaxDrawdownGp, peakEquity - equity);
    }
  };

  for (const cycle of sorted) {
    closeDue(cycle.buyAt);
    if (active.some((position) => position.itemId === cycle.itemId)) {
      skippedDuplicateItem++;
      continue;
    }
    if (active.length >= profile.slots) {
      skippedNoSlot++;
      continue;
    }
    const positionCap = Math.floor((profile.bankrollGp * profile.maxPositionPct) / 100);
    const budgetQuantity = Math.floor(Math.min(cash, positionCap) / cycle.buyGp);
    if (budgetQuantity < 1) {
      skippedBudget++;
      continue;
    }
    const buyVolume = Math.floor((Math.max(0, cycle.buyVolume) * profile.volumeSharePct) / 100);
    const sellVolume = Math.floor((Math.max(0, cycle.sellVolume) * profile.volumeSharePct) / 100);
    const quantity = Math.min(
      Math.max(0, Math.floor(cycle.buyLimit)),
      budgetQuantity,
      buyVolume,
      sellVolume,
    );
    if (quantity < 1) {
      skippedVolume++;
      continue;
    }
    const costGp = quantity * cycle.buyGp;
    const sellAfterTaxGp = quantity * (cycle.sellGp - geTax(cycle.itemName, cycle.sellGp));
    const netGp = sellAfterTaxGp - costGp;
    const holdHours = (cycle.sellAt - cycle.buyAt) / 3_600_000;
    cash -= costGp;
    slotHours += holdHours;
    accepted++;
    active.push({
      itemId: cycle.itemId,
      sellAt: cycle.sellAt,
      costGp,
      proceedsGp: sellAfterTaxGp,
      netGp,
      holdHours,
    });
  }
  closeDue(Number.POSITIVE_INFINITY);
  const netGp = cash - profile.bankrollGp;
  return {
    startingBankGp: profile.bankrollGp,
    finalBankGp: cash,
    netGp,
    netRoi: (netGp / profile.bankrollGp) * 100,
    trades: accepted,
    wins,
    winPct: accepted ? (wins / accepted) * 100 : 0,
    skippedNoSlot,
    skippedDuplicateItem,
    skippedBudget,
    skippedVolume,
    slotHours,
    netGpPerSlotHour: slotHours ? realizedProfit / slotHours : null,
    realizedMaxDrawdownGp,
  };
}
