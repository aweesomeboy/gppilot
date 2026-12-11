import { ZodError } from "zod";

export const publicMarketHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=60",
};
export const marketJson = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { ...publicMarketHeaders, ...(status >= 400 ? { "Cache-Control": "no-store" } : {}) },
});
export function marketApiError(error: unknown) {
  if (error instanceof ZodError) return marketJson({ error: "Invalid query parameters",
    details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) }, 400);
  console.error("Public market suggestions failed", error);
  return marketJson({ error: "Live prices are temporarily unavailable. Please try again." }, 502);
}