import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getMarketSummary } from "@/lib/market-summary.functions";
import { summaryCandidates } from "@/lib/market-summary";
import type { BuyMode, MarketTab, ScreenerItem } from "@/lib/market-screener";

export function MarketAiSummary({ rows, tab, at, cash, mode }: { rows: ScreenerItem[]; tab: MarketTab; at: number; cash: number | null; mode: BuyMode }) {
  const summarize = useServerFn(getMarketSummary);
  const input = { candidates: summaryCandidates(rows, tab), tab, at, cash, mode };
  const key = JSON.stringify(input);
  const [requestedKey, setRequestedKey] = useState("");
  const mutation = useMutation({ mutationFn: summarize, retry: false });
  const current = requestedKey === key;
  const result = current ? mutation.data : undefined;
  const empty = input.candidates.length === 0;
  return <section aria-label="AI market summary" className="my-4 border-y border-gold/30 py-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-gold"><Sparkles className="h-4 w-4" />AI opportunity summary</h2>
      <Button size="sm" variant="outline" disabled={empty || mutation.isPending} onClick={() => { setRequestedKey(key); mutation.mutate({ data: input }); }}>
        {mutation.isPending ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : result?.text ? <RefreshCw /> : <Sparkles />}
        {mutation.isPending ? "Summarizing…" : result?.text ? "Refresh summary" : "Summarize opportunities"}
      </Button>
    </div>
    <div aria-live="polite" className="mt-3 max-w-4xl whitespace-pre-line break-words text-sm leading-relaxed">
      {empty ? <p className="text-muted-foreground">{tab === "flux" ? "No market signals match these filters." : "No profitable opportunities match these filters."}</p> : current && mutation.isPending ? <p className="text-muted-foreground">Reviewing profit, volume and momentum…</p> : result?.error || (current && mutation.isError) ? <p role="alert" className="text-down">{result?.error ?? "Could not load the summary. Please try again later."}</p> : result?.text ? result.text : <p className="text-muted-foreground">{requestedKey ? "Results changed · summary needs updating." : `${input.candidates.length} top ${tab === "flux" ? "signals" : "profitable opportunities"} from your current results`}</p>}
    </div>
  </section>;
}