import { useEffect, useState } from "react";
import { ago } from "@/lib/osrs";

/** Hydration-safe "x ago" label that ticks every 15s on the client. */
export function TimeAgo({ t }: { t: number | null }) {
  const [, setTick] = useState(0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const id = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, []);
  return <span suppressHydrationWarning>{mounted ? ago(t) : "…"}</span>;
}
