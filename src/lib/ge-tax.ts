/** GE tax: 2% of sell price, capped at 5m, items sold under 50gp exempt. */
export const geTax = (sell: number) =>
  sell < 50 ? 0 : Math.min(Math.floor(sell * 0.02), 5_000_000);
