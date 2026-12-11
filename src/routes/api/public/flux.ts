import { createFileRoute } from "@tanstack/react-router";
import { getMarketApiPage, parseFluxQuery } from "@/lib/market-api";
import { getMarket } from "@/lib/osrs.functions";
import { marketApiError, marketJson, publicMarketHeaders } from "@/lib/public-market-response";

export const Route = createFileRoute("/api/public/flux")({
  server: { handlers: {
    OPTIONS: async () => new Response(null, { status: 204, headers: publicMarketHeaders }),
    GET: async ({ request }) => {
      try {
        const query = parseFluxQuery(new URL(request.url).searchParams);
        const market = await getMarket();
        return marketJson({ source: "RuneScape Wiki Real-Time Prices API", priceUpdatedAt: new Date(market.at).toISOString(),
          ...getMarketApiPage(market.items, "flux", query) });
      } catch (error) { return marketApiError(error); }
    },
  } },
});