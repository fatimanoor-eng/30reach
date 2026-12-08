// What the competitor suggestions list needs from its page (Discovery 2.0): reading a ticked row's site and
// smart add (a name or a website). Shared by Add client's Review step and Competitors › Find competitors.
import { siteHost } from "../../../lib/client-rules";
import { findCompetitor, isFailure, readAccounts } from "./add-client-api";
import type { CompetitorDraft } from "./add-client-rules";
import type { CompetitorActions } from "./CompetitorPicker";
import { siteGivenName } from "../../competitors/find-competitors";

export function makeCompetitorActions({
  scanId,
  rows,
  patchRow,
  addRow,
  addCredits,
  isTracked,
}: {
  /** The run's id: its usage rows are claimed by the client. */
  scanId: string;
  /** The rows in the list now. */
  rows: readonly CompetitorDraft[];
  /** Patch one row (functional: answers arrive after other edits) and count the credits it used. */
  patchRow: (key: string, patch: Partial<CompetitorDraft>, credits?: number) => void;
  /** Add a found row (ticked) and count its credits. */
  addRow: (row: CompetitorDraft, credits: number) => void;
  /** Credits spent with nothing to show for them (not found, or a duplicate). */
  addCredits: (n: number) => void;
  /** Find competitors: a brand the client already tracks counts as a duplicate. */
  isTracked?: (row: CompetitorDraft) => boolean;
}): CompetitorActions {
  return {
    onRead: (key) => {
      const row = rows.find((c) => c.key === key);
      if (!row) return;
      patchRow(key, { scanning: true });
      void readAccounts(scanId, row.website, row.name).then((r) => {
        if (isFailure(r) || !r.accounts) {
          patchRow(
            key,
            { scanning: false, scanned: true, accounts: [] },
            isFailure(r) ? 0 : r.credits,
          );
          return;
        }
        patchRow(
          key,
          {
            scanning: false,
            scanned: true,
            // Fix 8 Dec: the site's own name when it fits ("Bloom", not "Forbloom").
            name: siteGivenName(row.name, r.name, row.domain),
            accounts: r.accounts,
            logoPath: r.logoPath,
            logoUrl: r.logoUrl,
          },
          r.credits,
        );
      });
    },
    onFind: async (query) => {
      const taken = new Set(rows.map((c) => c.domain));
      const host = /\./.test(query) ? siteHost(query) : null;
      if (host && taken.has(host)) return "duplicate";
      const r = host
        ? await readAccounts(scanId, `https://${host}`)
        : await findCompetitor(scanId, query);
      if (isFailure(r)) return "failed";
      if ("notFound" in r) {
        addCredits(r.credits);
        return "not_found";
      }
      const extra = r as { website?: string; about?: string };
      const website = extra.website ?? `https://${host}`;
      const domain = siteHost(website) ?? host ?? "";
      if (taken.has(domain)) {
        addCredits(r.credits);
        return "duplicate";
      }
      const row: CompetitorDraft = {
        key: domain,
        name: (r.name || domain.split(".")[0]).slice(0, 60),
        website,
        domain,
        about: extra.about ?? "",
        accounts: r.accounts ?? [],
        ticked: true,
        inputs: {},
        group: "rival",
        why: "Added by you",
        scanned: true,
        logoPath: r.logoPath,
        logoUrl: r.logoUrl,
      };
      if (isTracked?.(row)) {
        addCredits(r.credits);
        return "duplicate";
      }
      addRow(row, r.credits);
      return "added";
    },
  };
}
