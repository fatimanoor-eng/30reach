// Competitors › Find competitors (4 Dec 2026): the client's details discovery needs when its site can't be
// read, and adding the ticked suggestions. The paid calls are Add client's (add-client-api.ts).
import type { SiteScan } from "../clients/add/add-client-rules";
import type { competitorRowsForCreate } from "../clients/add/add-client-rules";
import { supabase } from "../../lib/supabase";

/** What suggest-competitors needs, from the client's row (no site, or a site that can't be read). */
export async function clientProfile(
  clientId: string,
): Promise<
  Pick<SiteScan, "name" | "website" | "industry" | "description" | "country" | "queries" | "scope">
> {
  const { data, error } = await supabase
    .from("clients")
    .select("name, website, industry, description, country")
    .eq("id", clientId)
    .single();
  if (error || !data) throw error ?? new Error("not_found");
  const c = data as {
    name: string;
    website: string | null;
    industry: string | null;
    description: string | null;
    country: string | null;
  };
  return {
    name: c.name,
    website: c.website ?? "",
    industry: c.industry ?? "",
    description: c.description ?? "",
    country: c.country ?? "US",
    // No scan: the function searches "{industry} brands" (local, like a client without a profile).
    queries: [],
    scope: "local",
  };
}

/** The run's credits (scan + searches + pages) count for this client on the Usage page. */
export async function claimUsage(scanId: string, clientId: string) {
  await supabase.rpc("claim_scan_usage", { p_scan: scanId, p_client: clientId });
}

/** The ticked suggestions → competitors rows (same rows Add client's Create inserts). */
export async function addFoundCompetitors(
  clientId: string,
  rows: ReturnType<typeof competitorRowsForCreate>,
): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await supabase
    .from("competitors")
    .insert(rows.map((r) => ({ ...r, client_id: clientId })));
  if (error) throw error;
}
