import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("matches the public prices API route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/api/public/prices");

    expect(matches.at(-1)?.routeId).toBe("/api/public/prices");
  });

  it("matches the time-arbitrage page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/time-arbitrage");

    expect(matches.at(-1)?.routeId).toBe("/time-arbitrage");
  });

  it("matches the public recommendation API route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/api/public/recommendation");

    expect(matches.at(-1)?.routeId).toBe("/api/public/recommendation");
  });

  it("matches the public time-arbitrage API route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/api/public/time-arbitrage");

    expect(matches.at(-1)?.routeId).toBe("/api/public/time-arbitrage");
  });

  it("matches the public plan API route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/api/public/plan");

    expect(matches.at(-1)?.routeId).toBe("/api/public/plan");
  });
});
