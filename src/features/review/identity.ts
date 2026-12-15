// Who the preview shows as the poster: the client's name, handle per platform and logo, like Studio's feed.
// Part 2 (11 Dec): the views read it from IdentityContext, so the same views work for the team (signed in, read
// from the client's settings and brand) and on the client's review link (sent by review-public).
import { createContext, useCallback, useContext } from "react";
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
  /** Profile setup items: which part of the profile the image is. */
  part?: "banner" | "avatar";
};

export type Identity = {
  name: string;
  handle: string;
  logo: string | null;
  website: string | null;
  /** Round D: the bio from Client settings (null: none yet), cut per platform where it shows. */
  bio: string | null;
};

export type IdentityFor = (platform: ReviewPlatform) => Identity;

/** Who posts, per platform. The Review page and the client's review link each provide it. */
export const IdentityContext = createContext<IdentityFor | null>(null);

/** "Acme Studio" → "acmestudio" (when the client has no handle saved for the platform). */
export const handleFrom = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "brand";

/** The poster for one platform (from IdentityContext). */
export function useIdentity(platform: ReviewPlatform): Identity {
  const identity = useContext(IdentityContext);
  if (!identity) throw new Error("useIdentity needs an IdentityContext provider");
  return identity(platform);
}

/** Identity from plain data (the review link): handles per platform, else one made from the name. */
export function identityFrom(client: {
  name: string;
  handles: Partial<Record<string, string>>;
  logo: string | null;
  website: string | null;
  bio?: string | null;
}): IdentityFor {
  return (platform) => ({
    name: client.name,
    handle: client.handles[platform] || handleFrom(client.name),
    logo: client.logo,
    website: client.website,
    bio: client.bio ?? null,
  });
}

/** The team's: name, handle (Client settings › platforms) and logo (brand logo, else the client logo). */
export function useTeamIdentity(): IdentityFor {
  const client = useClient();
  const name = client.data?.short_name?.trim() || client.data?.name || "";
  const rows = usePlatformRows(client.data?.id);
  const assets = useBrandAssets(client.data?.id);
  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const logo = (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null;
  const website =
    client.data?.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || null;
  const bio = client.data?.bio?.trim() || null;
  const handles = rows.data;
  return useCallback(
    (platform: ReviewPlatform) => {
      const saved = handles
        ?.find((r) => r.platform === platform)
        ?.account_handle?.replace(/^@/, "")
        .trim();
      return { name, handle: saved || handleFrom(name), logo, website, bio };
    },
    [handles, name, logo, website, bio],
  );
}
