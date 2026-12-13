import { Fragment, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ListFilters, type FilterField } from './ListFilters';
import { RecipeBatchPlanner } from './RecipeBatchPlanner';
import { UnpricedRecipes } from './UnpricedRecipes';
import { Confidence } from './Indicators';
import { TimeAgo } from './TimeAgo';
import { emptyFilters, matchesMembership, matchesRanges } from '@/lib/list-filters';
import { screenSets, type SetOpportunity } from '@/lib/set-screener';
import { compareNumbers } from '@/lib/market-screener';
import { RECIPES } from '@/lib/recipes';
import { fmt, iconUrl, signed, slugify } from '@/lib/osrs';
import type { MarketItem } from '@/lib/osrs.functions';

const fields: FilterField[] = [
  { key: 'profit', label: 'Net profit / exchange', unit: 'gp' }, { key: 'roi', label: 'ROI', unit: '%' },
  { key: 'cost', label: 'Material cost', unit: 'gp' }, { key: 'volume', label: 'Bottleneck exchanges / 24h' },
  { key: 'inputVolume', label: 'Input volume / 24h' }, { key: 'outputVolume', label: 'Output volume / 24h' },
  { key: 'limit', label: 'Exchanges / 4h limit' }, { key: 'limitProfit', label: 'Budgeted 4h profit', unit: 'gp' },
  { key: 'confidence', label: 'Confidence', unit: '0–100' },
];
const columns = [
  { key: 'cost', label: 'Buy cost', gp: true }, { key: 'value', label: 'Sell value', gp: true },
  { key: 'tax', label: 'GE tax', gp: true }, { key: 'profit', label: 'Net profit', gp: true, tone: true },
  { key: 'roi', label: 'ROI', percent: true, tone: true }, { key: 'inputVolume', label: 'Input vol / 24h' },
  { key: 'outputVolume', label: 'Output vol / 24h' }, { key: 'batches', label: 'Exchanges / 24h*' },
  { key: 'limit', label: 'Exchanges / 4h' }, { key: 'quantity', label: 'Budgeted qty' },
  { key: 'limitProfit', label: '4h profit (est.)', gp: true, tone: true },
] as const;
type Sort = typeof columns[number]['key'] | 'name';

export function SetsScreener({ items }: { items: MarketItem[] }) {
  const [query, setQuery] = useState('');
  const [action, setAction] = useState('all');
  const [patientBuy, setPatientBuy] = useState(true);
  const [patientSell, setPatientSell] = useState(true);
  const [cashInput, setCashInput] = useState('');
  const [filters, setFilters] = useState(() => ({ ...emptyFilters(), profitable: true }));
  const [sort, setSort] = useState<Sort>('profit');
  const [direction, setDirection] = useState<1 | -1>(-1);
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [batchSizes, setBatchSizes] = useState<Record<string, string>>({});
  const invalid = cashInput !== '' && (!Number.isFinite(Number(cashInput)) || Number(cashInput) < 0);
  const cash = cashInput === '' || invalid ? null : Math.floor(Number(cashInput));
  const opportunities = useMemo(() => screenSets(items, patientBuy, patientSell, cash), [items, patientBuy, patientSell, cash]);
  const rows = useMemo(() => opportunities.filter((r) => !invalid &&
    (action === 'all' || action === r.action) && r.name.toLowerCase().includes(query.toLowerCase()) &&
    matchesMembership(r.members, filters.membership) && (!filters.profitable || r.profit > 0) &&
    (cash == null || r.cost + r.extraGp <= cash) && matchesRanges({ ...r, volume: r.batches }, filters.ranges)
  ).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) * direction : compareNumbers(a[sort], b[sort], direction)), [opportunities, invalid, action, query, filters, cash, sort, direction]);
  const pricedNames = new Set(opportunities.map((r) => r.name));
  const unpriced = RECIPES.filter((r) => r.category === 'Sets' && !pricedNames.has(r.name) && r.name.toLowerCase().includes(query.toLowerCase()) && (action === 'all' || r.name.startsWith(action === 'make' ? 'Making ' : 'Breaking ')) && matchesMembership(r.members ?? [...r.inputs, ...r.outputs].some((line) => items.find((item) => item.name === line.name)?.members), filters.membership));
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const currentPage = Math.min(page, pages - 1);
  const sortBy = (key: Sort) => { setSort(key); setDirection(sort === key && direction === -1 ? 1 : -1); setPage(0); };
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <label className="relative min-w-0 flex-1 basis-64"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input aria-label="Search sets" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Search sets…" className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring" /></label>
      <div className="flex gap-1" aria-label="Set direction">{[{ key: 'all', label: 'All' }, { key: 'make', label: 'Making' }, { key: 'break', label: 'Breaking' }].map((next) => <Button key={next.key} size="sm" variant={action === next.key ? 'secondary' : 'ghost'} aria-pressed={action === next.key} onClick={() => { setAction(next.key); setPage(0); }}>{next.label}</Button>)}</div>
    </div>
    <div className="mb-4 flex flex-wrap gap-x-6 gap-y-3 border-y border-border py-3">
      {[{ label: 'Buy', patient: patientBuy, change: setPatientBuy }, { label: 'Sell', patient: patientSell, change: setPatientSell }].map(({ label, patient, change }) => <div key={label} className="flex items-center gap-1"><span className="mr-2 text-xs text-muted-foreground">{label}</span>{[true, false].map((value) => <Button key={String(value)} size="sm" variant={patient === value ? 'secondary' : 'ghost'} aria-label={`${value ? 'Patient' : 'Instant'} ${label.toLowerCase()} sets`} aria-pressed={patient === value} onClick={() => change(value)}>{value ? 'Patient' : 'Instant'}</Button>)}</div>)}
      <div className="flex flex-wrap items-center gap-1"><span className="mr-2 text-xs text-muted-foreground">Cash stack</span>{[['Any', ''], ['1M', '1000000'], ['5M', '5000000'], ['20M', '20000000'], ['100M', '100000000']].map(([label, value]) => <Button key={label} size="sm" variant={cashInput === value ? 'secondary' : 'ghost'} onClick={() => { setCashInput(value ?? ''); setPage(0); }}>{label}</Button>)}<input aria-label="Sets cash stack" type="number" min="0" step="1" placeholder="Custom GP" value={cashInput} aria-invalid={invalid} onChange={(e) => { setCashInput(e.target.value); setPage(0); }} className="h-8 w-32 rounded-md border border-input bg-card px-2 font-mono text-xs" /></div>
    </div>
    {invalid && <p role="alert" className="mb-3 text-sm text-down">Enter a non-negative cash amount.</p>}
    <div className="mb-4 text-xs leading-relaxed text-muted-foreground">Free exchange at a Grand Exchange clerk; no skill requirement. Net profit deducts 2% GE tax from each sold component, capped at 5M gp per item. 4h capacity uses the smallest input buy limit and your cash stack. *Daily exchange volume is the lowest item volume divided by its required quantity, not guaranteed fills or earnings. Confidence reflects the weakest item quote.</div>
    <ListFilters value={filters} onChange={(next) => { setFilters(next); setPage(0); }} count={rows.length} fields={fields} showProfitable />
    <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span>{rows.length} set opportunities · {opportunities.filter((r) => r.profit > 0).length} profitable before filters</span><span>{patientBuy ? 'Patient' : 'Instant'} buy → {patientSell ? 'Patient' : 'Instant'} sell</span></div>
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full border-separate border-spacing-0 text-sm"><caption className="sr-only">Making and breaking set opportunities</caption><thead className="border-b-2 border-gold/50 bg-muted/50 text-xs text-muted-foreground"><tr>
        <th className="pinned-cell px-3 text-left"><Button variant="ghost" size="sm" onClick={() => sortBy('name')}>Set / exchange<ArrowUpDown /></Button></th>
        {columns.map((col) => <th key={col.key} aria-sort={sort === col.key ? direction === -1 ? 'descending' : 'ascending' : 'none'} className="whitespace-nowrap px-2 text-right"><Button variant="ghost" size="sm" onClick={() => sortBy(col.key)} className={sort === col.key ? 'text-gold' : ''}>{col.label}{sort === col.key ? direction === -1 ? ' ↓' : ' ↑' : <ArrowUpDown />}</Button></th>)}
        <th className="px-3">Confidence</th><th className="whitespace-nowrap px-3">Oldest quote</th>
      </tr></thead><tbody>
        {rows.slice(currentPage * 25, (currentPage + 1) * 25).map((r) => <Fragment key={r.name}>
          <tr className="border-b border-border/60 odd:bg-muted/20 hover:bg-accent/50">
            <td className="pinned-cell px-3 py-3"><Button variant="ghost" aria-label={`Details for ${r.name}`} aria-expanded={expanded === r.name} onClick={() => setExpanded(expanded === r.name ? null : r.name)} className="h-auto w-40 sm:w-64 justify-start whitespace-normal px-0 text-left">
              <img src={iconUrl((r.action === 'make' ? r.outputs : r.inputs)[0]?.item.icon ?? '')} alt="" loading="lazy" className="h-8 w-8 shrink-0 object-contain" /><span className="min-w-0 flex-1"><span className="block break-words text-gold">{r.name}</span><span className="block text-[10px] text-muted-foreground">{r.members ? 'Members' : 'F2P'} · {r.action === 'make' ? `${r.inputs.length} pieces → 1 set` : `1 set → ${r.outputs.length} pieces`}</span></span>{expanded === r.name ? <ChevronUp /> : <ChevronDown />}</Button></td>
            {columns.map((col) => <td key={col.key} className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums"><SetValue recipe={r} column={col} /></td>)}
            <td className="px-3"><Confidence v={r.confidence} /></td><td className="whitespace-nowrap px-3 text-xs text-muted-foreground"><TimeAgo t={r.lastTrade} /></td>
          </tr>
          {expanded === r.name && <tr><td colSpan={columns.length + 3} className="p-4"><div className="sticky left-4 w-[calc(100vw-5rem)] max-w-5xl">
            <div className="grid gap-5 md:grid-cols-2">{[{ label: 'Inputs · buy', lines: r.inputs }, { label: 'Outputs · sell', lines: r.outputs }].map(({ label, lines }) => <div key={label}><h3 className="mb-2 text-xs font-semibold text-muted-foreground">{label}</h3><ul className="space-y-2">{lines.map((line) => <li key={line.item.id} className="flex items-center gap-2 text-xs"><img src={iconUrl(line.item.icon)} alt="" className="h-7 w-7 shrink-0 object-contain" /><Link to="/item/$slug" params={{ slug: slugify(line.item.name) }} className="min-w-0 flex-1 break-words text-gold hover:underline">{line.qty} × {line.item.name}</Link><span className="shrink-0 text-right font-mono">{fmt(line.price)} gp<span className="block text-[10px] text-muted-foreground">{fmt(line.item.highVol + line.item.lowVol)} / 24h · limit {fmt(line.item.limit)}</span></span></li>)}</ul></div>)}</div>
            <RecipeBatchPlanner recipe={r} size={batchSizes[r.name] ?? '1'} onSizeChange={(size) => setBatchSizes((old) => ({ ...old, [r.name]: size }))} />
          </div></td></tr>}
        </Fragment>)}
        {rows.length === 0 && <tr><td colSpan={columns.length + 3} className="p-10 text-center text-muted-foreground">No set opportunities match these prices and filters.<Button variant="link" onClick={() => { setFilters(emptyFilters()); setQuery(''); setCashInput(''); setAction('all'); }}>Reset filters</Button></td></tr>}
      </tbody></table>
    </div>
    <div className="my-4 flex items-center justify-center gap-3 text-sm"><Button variant="ghost" size="icon" aria-label="Previous sets page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button><span>Page {currentPage + 1} of {pages}</span><Button variant="ghost" size="icon" aria-label="Next sets page" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button></div>
    <UnpricedRecipes recipes={unpriced} items={items} />
    <p className="mt-4 text-xs text-muted-foreground">Set contents: <a href="https://oldschool.runescape.wiki/w/Item_set" target="_blank" rel="noreferrer" className="text-gold underline">OSRS Wiki</a> · CC BY-NC-SA 3.0. Barrows and moon equipment must be undamaged.</p>
  </>;
}

function SetValue({ recipe, column }: { recipe: SetOpportunity; column: typeof columns[number] }) {
  const value = recipe[column.key];
  if (value == null) return <span className="text-muted-foreground">—</span>;
  const tone = 'tone' in column && column.tone;
  return <span title={fmt(value)} className={tone ? value > 0 ? 'text-up' : value < 0 ? 'text-down' : 'text-muted-foreground' : ''}>{'percent' in column ? `${value.toFixed(2)}%` : tone ? signed(value) : fmt(value, 'gp' in column)}</span>;
}
