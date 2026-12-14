import { createFileRoute } from "@tanstack/react-router";
import { createRecommendationApi } from "@/lib/recommendation-api";
import { getMarket } from "@/lib/osrs.functions";

const recommendationApi = createRecommendationApi(getMarket);

export const Route = createFileRoute("/api/public/recommendation")({
  server: {
    handlers: {
      OPTIONS: () => recommendationApi.handleOptions(),
      POST: async ({ request }) => recommendationApi.handlePost(request),
    },
  },
});
