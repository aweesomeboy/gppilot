import { createFileRoute } from "@tanstack/react-router";
import { marketApiError, marketJson, publicMarketHeaders } from "@/lib/public-market-response";
import { buildPublicPlan, parsePlanQuery } from "@/lib/plan-api";
import { getMarket } from "@/lib/osrs.functions";

export const Route = createFileRoute("/api/public/plan")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: publicMarketHeaders }),
      GET: async ({ request }) => {
        try {
          const query = parsePlanQuery(new URL(request.url).searchParams);
          const market = await getMarket();
          return marketJson(buildPublicPlan(market.items, query, market.at));
        } catch (error) {
          return marketApiError(error);
        }
      },
    },
  },
});
