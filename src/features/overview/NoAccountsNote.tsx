import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { BrandAvatar } from "../../components/BrandAvatar";
import { useClient, useClientPath } from "../../lib/useClient";
import { usePlatformRows } from "../clients/clients-api";
import { hasOwnAccounts } from "./self-audit";

/**
 * Self-audit (2 Dec 2026, Figma 06e–06f "No accounts"): a calm dashed note when the client has no accounts
 * of its own to compare, linking to Client settings. Nothing while loading or if the read fails.
 */
export function NoAccountsNote({ className = "" }: { className?: string }) {
  const client = useClient();
  const path = useClientPath();
  const rows = usePlatformRows(client.data?.id);
  if (!client.data || !rows.data || hasOwnAccounts(rows.data)) return null;
  return (
    <p
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-dashed border-line bg-surface px-4 py-3 text-body-sm md:w-fit ${className}`}
    >
      <BrandAvatar
        initials={client.data.initials || client.data.name.slice(0, 2)}
        logoPath={client.data.logo_path}
        size="md"
      />
      <span className="min-w-0 flex-1">
        Add your accounts in Client settings to see how you compare.
      </span>
      <Link
        to={path("/client-settings")}
        className="inline-flex min-h-11 items-center gap-1 font-medium hover:underline md:min-h-0"
      >
        Client settings
        <ChevronRight size={16} aria-hidden="true" />
      </Link>
    </p>
  );
}
