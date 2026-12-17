import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { collectWikiHourly } from "@/lib/price-history.server";

export const Route = createFileRoute("/api/cron/collect-wiki-hourly")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authResponse = await authenticateCronRequest(request);
        if (authResponse) return authResponse;
        return Response.json(await collectWikiHourly());
      },
    },
  },
});
