import { createFileRoute } from "@tanstack/react-router";
import { getTimeArbitrage } from "@/lib/time-arbitrage.functions";
import { marketApiError, marketJson, publicMarketHeaders } from "@/lib/public-market-response";
import {
  PUBLIC_TIME_ARBITRAGE_CACHE_CONTROL,
  toPublicTimeArbitrageResponse,
} from "@/lib/time-arbitrage-api";

export const Route = createFileRoute("/api/public/time-arbitrage")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: publicMarketHeaders }),
      GET: async ({ request }) => {
        if (new URL(request.url).search) {
          return marketJson({ error: "This endpoint does not accept query parameters" }, 400);
        }
        try {
          const result = await getTimeArbitrage();
          return Response.json(toPublicTimeArbitrageResponse(result), {
            headers: {
              ...publicMarketHeaders,
              "Cache-Control": PUBLIC_TIME_ARBITRAGE_CACHE_CONTROL,
            },
          });
        } catch (error) {
          return marketApiError(error);
        }
      },
    },
  },
});
