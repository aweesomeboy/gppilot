import { createFileRoute } from "@tanstack/react-router";
import { handlePricesGet, handlePricesOptions } from "@/lib/prices-api";
import { getMarket } from "@/lib/osrs.functions";

export const Route = createFileRoute("/api/public/prices")({
  server: {
    handlers: {
      OPTIONS: handlePricesOptions,
      GET: async ({ request }) => handlePricesGet(request, getMarket),
    },
  },
});
