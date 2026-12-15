import { Check, SlidersHorizontal, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { emptyFilters, type ListFilters as FilterState } from "@/lib/list-filters";

export type FilterField = { key: string; label: string; unit?: string };

export type FilterPreset = {
  key: string;
  label: string;
  side?: "min" | "max";
  options: ReadonlyArray<readonly [string, string]>;
};

const PRESETS = [
  {
    key: "volume",
    label: "Daily Volume",
    options: [
      ["Any", ""],
      ["1k+", "1000"],
      ["5k+", "5000"],
      ["20k+", "20000"],
      ["100k+", "100000"],
    ],
  },
  {
    key: "roi",
    label: "Min ROI %",
    options: [
      ["Any", ""],
      ["≥1%", "1"],
      ["≥3%", "3"],
      ["≥5%", "5"],
      ["≥10%", "10"],
    ],
  },
  {
    key: "profit",
    label: "Min Profit",
    options: [
      ["Any", ""],
      ["≥10k", "10000"],
      ["≥50k", "50000"],
      ["≥100k", "100000"],
      ["≥500k", "500000"],
    ],
  },
] as const satisfies ReadonlyArray<FilterPreset>;

const pillClass = "h-10 rounded-full px-3 text-xs sm:h-9";
const numberLabel = (value: string) =>
  Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 });

export function ListFilters({
  value,
  onChange,
  fields,
  skills,
  count,
  showProfitable = true,
  presets = PRESETS,
}: {
  value: FilterState;
  onChange: (value: FilterState) => void;
  fields: FilterField[];
  skills?: string[];
  count: number;
  showProfitable?: boolean;
  presets?: ReadonlyArray<FilterPreset>;
}) {
  const activeRanges = fields.filter(
    ({ key }) => value.ranges[key]?.min.trim() || value.ranges[key]?.max.trim(),
  );
  const active =
    activeRanges.length +
    Number(showProfitable && value.profitable) +
    Number(value.membership !== "all") +
    Number(Boolean(skills) && value.skill !== "all");
  const clearRange = (key: string) => {
    const ranges = { ...value.ranges };
    delete ranges[key];
    onChange({ ...value, ranges });
  };
  const activePills = [
    ...(value.membership !== "all"
      ? [
          {
            key: "membership",
            label: value.membership === "p2p" ? "Members" : "F2P",
            remove: () => onChange({ ...value, membership: "all" }),
          },
        ]
      : []),
    ...(showProfitable && value.profitable
      ? [
          {
            key: "profitable",
            label: "Profitable only",
            remove: () => onChange({ ...value, profitable: false }),
          },
        ]
      : []),
    ...(skills && value.skill !== "all"
      ? [{ key: "skill", label: value.skill, remove: () => onChange({ ...value, skill: "all" }) }]
      : []),
    ...activeRanges.map(({ key, label, unit }) => {
      const range = value.ranges[key];
      const bounds =
        range?.min && range?.max
          ? `${numberLabel(range.min)}–${numberLabel(range.max)}`
          : range?.min
            ? `≥${numberLabel(range.min)}`
            : `≤${numberLabel(range?.max ?? "")}`;
      return {
        key,
        label: `${label}: ${bounds}${unit ? ` ${unit}` : ""}`,
        remove: () => clearRange(key),
      };
    }),
  ];

  return (
    <section aria-label="Filters" className="mb-3 border-y border-border py-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-gold" />
          <h2 className="text-sm font-semibold">Filters</h2>
          <span role="status" className="min-w-0 text-xs text-muted-foreground">
            {count.toLocaleString()} results
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={active === 0}
          onClick={() => onChange(emptyFilters())}
          className="h-10 shrink-0 px-2 text-xs"
        >
          <RotateCcw />
          Reset all
          <span
            aria-label={`${active} active filters`}
            className="grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1 font-mono text-xs text-gold"
          >
            {active}
          </span>
        </Button>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-wrap items-end gap-4 lg:col-span-2">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs text-muted-foreground">Membership</legend>
            <div className="inline-flex rounded-full border border-border bg-card p-1">
              {(
                [
                  ["All", "all"],
                  ["Members", "p2p"],
                  ["F2P", "f2p"],
                ] as const
              ).map(([label, choice]) => (
                <Button
                  key={choice}
                  size="sm"
                  variant={value.membership === choice ? "secondary" : "ghost"}
                  aria-pressed={value.membership === choice}
                  onClick={() => onChange({ ...value, membership: choice })}
                  className={`${pillClass} ${value.membership === choice ? "text-gold" : "text-muted-foreground"}`}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
          {showProfitable && (
            <Button
              size="sm"
              variant="outline"
              aria-pressed={value.profitable}
              onClick={() => onChange({ ...value, profitable: !value.profitable })}
              className={`${pillClass} mb-1 ${value.profitable ? "border-up/40 bg-up/10 text-up hover:bg-up/15 hover:text-up" : "text-muted-foreground"}`}
            >
              <span
                className={`grid h-4 w-4 place-items-center rounded-full border ${value.profitable ? "border-up bg-up text-background" : "border-input"}`}
              >
                {value.profitable && <Check className="h-3 w-3" />}
              </span>
              Profitable only
            </Button>
          )}
          {skills && (
            <label className="min-w-0 text-xs text-muted-foreground">
              Skill
              <select
                aria-label="Skill"
                value={value.skill}
                onChange={(event) => onChange({ ...value, skill: event.target.value })}
                className="mt-2 block h-10 max-w-full rounded-md border border-input bg-card px-3 text-foreground focus:ring-2 focus:ring-ring"
              >
                <option value="all">All skills</option>
                {skills.map((skill) => (
                  <option key={skill}>{skill}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {presets
          .filter((preset) => fields.some((field) => field.key === preset.key))
          .map(({ key, label, side = "min", options }) => (
            <fieldset key={key} className="min-w-0">
              <legend className="mb-2 text-xs text-muted-foreground">{label}</legend>
              <div className="flex flex-wrap gap-1.5">
                {options.map(([text, amount]) => {
                  const range = value.ranges[key];
                  const otherSide = side === "min" ? "max" : "min";
                  const selected = (range?.[side] ?? "") === amount && !(range?.[otherSide] ?? "");
                  return (
                    <Button
                      key={text}
                      size="sm"
                      variant="outline"
                      aria-label={`${label}: ${text}`}
                      aria-pressed={selected}
                      onClick={() =>
                        amount === ""
                          ? clearRange(key)
                          : onChange({
                              ...value,
                              ranges: {
                                ...value.ranges,
                                [key]: {
                                  min: side === "min" ? amount : "",
                                  max: side === "max" ? amount : "",
                                },
                              },
                            })
                      }
                      className={`${pillClass} ${selected ? "border-gold/40 bg-gold/10 text-gold hover:bg-gold/15 hover:text-gold" : "bg-card text-muted-foreground"}`}
                    >
                      {text}
                    </Button>
                  );
                })}
              </div>
            </fieldset>
          ))}
      </div>

      {activePills.length > 0 && (
        <div
          aria-label="Active filters"
          className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3"
        >
          {activePills.map((pill) => (
            <Button
              key={pill.key}
              size="sm"
              variant="secondary"
              aria-label={`Remove ${pill.label}`}
              onClick={pill.remove}
              className="h-auto min-h-10 max-w-full rounded-full py-2 text-xs"
            >
              <span className="min-w-0 whitespace-normal break-words text-left">{pill.label}</span>
              <X className="shrink-0" />
            </Button>
          ))}
        </div>
      )}

      <Accordion type="single" collapsible className="mt-4 border-t border-border">
        <AccordionItem value="ranges" className="border-0">
          <AccordionTrigger className="py-3 text-xs text-muted-foreground hover:text-foreground hover:no-underline">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Advanced Ranges
              {activeRanges.length > 0 && (
                <span className="text-gold">· {activeRanges.length}</span>
              )}
            </span>
          </AccordionTrigger>
          <AccordionContent className="pb-1">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 pt-2 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map(({ key, label, unit }) => (
                <fieldset key={key} className="min-w-0">
                  <legend className="mb-2 text-xs text-muted-foreground">
                    {label}
                    {unit && ` (${unit})`}
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(["min", "max"] as const).map((side) => (
                      <input
                        key={side}
                        type="number"
                        step="any"
                        aria-label={`${side === "min" ? "Minimum" : "Maximum"} ${label}`}
                        placeholder={side === "min" ? "Min" : "Max"}
                        value={value.ranges[key]?.[side] ?? ""}
                        onChange={(event) =>
                          onChange({
                            ...value,
                            ranges: {
                              ...value.ranges,
                              [key]: {
                                min: value.ranges[key]?.min ?? "",
                                max: value.ranges[key]?.max ?? "",
                                [side]: event.target.value,
                              },
                            },
                          })
                        }
                        className="h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 font-mono text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                      />
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
