import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListFilters } from "@/components/ListFilters";
import { emptyFilters, matchesRanges } from "@/lib/list-filters";

afterEach(cleanup);
const fields = [{ key: "volume", label: "Daily volume" }, { key: "roi", label: "ROI", unit: "%" }, { key: "profit", label: "Net profit", unit: "gp" }];

describe("Quick filter controls", () => {
  it.each([
    ["Daily Volume", "volume", [["1k+", 1000], ["5k+", 5000], ["20k+", 20000], ["100k+", 100000]]],
    ["Min ROI %", "roi", [["≥1%", 1], ["≥3%", 3], ["≥5%", 5], ["≥10%", 10]]],
    ["Min Profit", "profit", [["≥10k", 10000], ["≥50k", 50000], ["≥100k", 100000], ["≥500k", 500000]]],
  ] as const)("%s presets set inclusive minimums", (label, key, options) => {
    const onChange = vi.fn();
    render(<ListFilters value={emptyFilters()} fields={fields} count={10} onChange={onChange} />);
    for (const [text, threshold] of options) {
      fireEvent.click(screen.getByRole("button", { name: `${label}: ${text}` }));
      const next = onChange.mock.lastCall?.[0];
      expect(next.ranges[key]).toEqual({ min: String(threshold), max: "" });
      expect(matchesRanges({ [key]: threshold }, next.ranges)).toBe(true);
      expect(matchesRanges({ [key]: threshold - 1 }, next.ranges)).toBe(false);
      expect(matchesRanges({ [key]: null }, next.ranges)).toBe(false);
    }
  });
  it("replaces the entire selected range without changing other filters", () => {
    const onChange = vi.fn();
    const value = { ...emptyFilters(), membership: "p2p", ranges: { roi: { min: "2", max: "4" }, volume: { min: "1000", max: "" } } };
    render(<ListFilters value={value} fields={fields} count={5} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Min ROI %: ≥5%" }));
    expect(onChange.mock.lastCall?.[0]).toEqual({ ...value, ranges: { ...value.ranges, roi: { min: "5", max: "" } } });
    fireEvent.click(screen.getByRole("button", { name: "Min ROI %: Any" }));
    expect(onChange.mock.lastCall?.[0]).toEqual({ ...value, ranges: { volume: value.ranges.volume } });
  });
  it("removes one active filter and resets every shared filter", () => {
    const onChange = vi.fn();
    const value = { ...emptyFilters(), membership: "f2p", profitable: true, ranges: { profit: { min: "10000", max: "" } } };
    render(<ListFilters value={value} fields={fields} count={5} onChange={onChange} />);
    fireEvent.click(within(screen.getByLabelText("Active filters")).getByRole("button", { name: "Remove F2P" }));
    expect(onChange.mock.lastCall?.[0]).toEqual({ ...value, membership: "all" });
    fireEvent.click(screen.getByRole("button", { name: /Reset all/ }));
    expect(onChange.mock.lastCall?.[0]).toEqual(emptyFilters());
  });
  it("keeps custom ranges editable and preserves the opposite bound", () => {
    const onChange = vi.fn();
    const value = { ...emptyFilters(), ranges: { profit: { min: "10000", max: "" } } };
    render(<ListFilters value={value} fields={fields} count={5} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Advanced Ranges/ }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Maximum Net profit" }), { target: { value: "50000" } });
    expect(onChange.mock.lastCall?.[0].ranges.profit).toEqual({ min: "10000", max: "50000" });
  });
});