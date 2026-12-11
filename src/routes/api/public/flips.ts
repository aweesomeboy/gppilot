import { createFileRoute } from "@tanstack/react-router";
import { ZodError } from "zod";
import { getFlipApiPage, parseFlipQuery } from "@/lib/flips-api";
import { getMarket } from "@/lib/osrs.functions";

const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=60",
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: responseHeaders });
}

export const Route = createFileRoute("/api/public/flips")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: responseHeaders }),
      GET: async ({ request }) => {
        try {
          const query = parseFlipQuery(new URL(request.url).searchParams);
          const market = await getMarket();
          return json({
            source: "RuneScape Wiki Real-Time Prices API",
            priceUpdatedAt: new Date(market.at).toISOString(),
            ...getFlipApiPage(market.items, query),
          });
        } catch (error) {
          if (error instanceof ZodError) {
            return json({
              error: "Invalid query parameters",
              details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
            }, 400);
          }
          console.error("Public flip suggestions failed", error);
          return json({ error: "Live prices are temporarily unavailable. Please try again." }, 502);
        }
      },
    },
  },
});
