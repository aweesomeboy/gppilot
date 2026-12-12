import { createFileRoute } from "@tanstack/react-router";
import { getAlertApiResponse, parseAlertQuery } from "@/lib/alerts";
import { getMarket } from "@/lib/osrs.functions";
import { marketApiError, marketJson, publicMarketHeaders } from "@/lib/public-market-response";

export const Route = createFileRoute("/api/public/alerts")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: publicMarketHeaders }),
      GET: async ({ request }) => {
        try {
          const query = parseAlertQuery(new URL(request.url).searchParams);
          const market = await getMarket();
          return marketJson(
            getAlertApiResponse(market.items, query, new Date().toISOString(), market.at),
          );
        } catch (error) {
          return marketApiError(error);
        }
      },
    },
  },
});
