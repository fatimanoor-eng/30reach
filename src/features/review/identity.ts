// Who the preview shows as the poster: the client's name, handle per platform and logo, like Studio's feed.
import { useClient } from "../../lib/useClient";
import { useAssetUrls, useBrandAssets } from "../brand/brand-api";
import { useLogoUrl, usePlatformRows } from "../clients/clients-api";
import type { MediaType, ReviewPlatform } from "./review-rules";

export type PreviewMedia = {
  key: string;
  type: MediaType;
  url: string | null;
  width: number | null;
  height: number | null;
  /** PDFs (LinkedIn documents). */
  pages?: number | null;
};

export type Identity = {
  name: string;
  handle: string;
  logo: string | null;
  website: string | null;
};

/** "OBU Health" → "obuhealth" (when the client has no handle saved for the platform). */
export const handleFrom = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "brand";

/** Name, handle (Client settings › platforms) and logo (brand logo, else the client logo), like Studio's feed. */
export function useIdentity(platform: ReviewPlatform): Identity {
  const client = useClient();
  const name = client.data?.short_name?.trim() || client.data?.name || "";
  const rows = usePlatformRows(client.data?.id);
  const assets = useBrandAssets(client.data?.id);
  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const saved = rows.data
    ?.find((r) => r.platform === platform)
    ?.account_handle?.replace(/^@/, "")
    .trim();
  return {
    name,
    handle: saved || handleFrom(name),
    logo: (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null,
    website: client.data?.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || null,
  };
}
