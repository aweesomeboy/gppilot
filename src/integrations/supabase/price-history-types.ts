import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

type PricePointsTable = {
  Row: {
    item_id: number;
    ts: string;
    source: "wiki" | "ge-tracker";
    step: "1h" | "6h";
    avg_high: number | null;
    avg_low: number | null;
    high_volume: number;
    low_volume: number;
  };
  Insert: {
    item_id: number;
    ts: string;
    source: "wiki" | "ge-tracker";
    step: "1h" | "6h";
    avg_high?: number | null;
    avg_low?: number | null;
    high_volume?: number;
    low_volume?: number;
  };
  Update: {
    item_id?: number;
    ts?: string;
    source?: "wiki" | "ge-tracker";
    step?: "1h" | "6h";
    avg_high?: number | null;
    avg_low?: number | null;
    high_volume?: number;
    low_volume?: number;
  };
  Relationships: [];
};

type PriceHistoryDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: { price_points: PricePointsTable };
  };
};

export function withPriceHistoryTable(
  client: SupabaseClient<Database>,
): SupabaseClient<PriceHistoryDatabase> {
  return client as unknown as SupabaseClient<PriceHistoryDatabase>;
}
