import { Link } from "react-router";
import { Avatar } from "../../components/Avatar";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { BrandAvatar } from "../../components/BrandAvatar";
import { Button } from "../../components/Button";
import type { Competitor } from "../../lib/useCompetitors";
import type { Brand } from "./brand-rules";
import { clientColours, clientPalette, headlineWords, lookLine, type PullLook } from "./look-rules";

export type LookState =
  | { kind: "no_pull" }
  | { kind: "making" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; look: PullLook };

/**
 * 18c "Next to competitors": how everyone in the client's space looks, from competitors' top posts in the
 * latest pull. The client's row first (its own brand colours and photos), then each competitor's colours
 * (read from their pictures) and style words (Groq vision), then Blip's note.
 */
export function NextToCompetitors({
  state,
  brand,
  shortName,
  clientLogoUrl,
  competitors,
  onRetry,
  compact = false,
}: {
  state: LookState;
  brand: Brand;
  shortName: string;
  clientLogoUrl?: string | null;
  competitors: Competitor[];
  onRetry: () => void;
  /** Phone section page: the same rows, a little tighter. */
  compact?: boolean;
}) {
  if (state.kind === "no_pull")
    return (
      <p className="text-body-sm text-muted">
        After the first Refresh, Blip compares {shortName}’s look with competitors’ top posts.
      </p>
    );
  if (state.kind === "making")
    return (
      <div aria-busy="true" aria-live="polite" className="flex flex-col gap-3">
        <p className="text-body-sm text-muted">Blip’s looking at their top posts…</p>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-12 animate-pulse rounded-control bg-soft motion-reduce:animate-none"
          />
        ))}
      </div>
    );
  if (state.kind === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-body-sm text-muted">
          {state.message}
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );

  const look = state.look;
  const client = look.brands.find((b) => b.key === "client");
  const rows = look.brands.filter((b) => b.key !== "client");
  const missingPictures = competitors.filter((c) => !rows.some((r) => r.key === c.id));
  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="How each brand looks" className="flex flex-col">
        <Row
          highlight
          avatar={
            <Avatar
              initials={shortName.slice(0, 3).toUpperCase()}
              tone="dark"
              size="lg"
              src={clientLogoUrl}
            />
          }
          name={shortName}
          palette={clientPalette(brand)}
          line={lookLine(clientColours(brand), client?.style, headlineWords(brand))}
          compact={compact}
        />
        {rows.map((r) => {
          const c = competitors.find((x) => x.id === r.key);
          return (
            <Row
              key={r.key}
              avatar={
                <BrandAvatar
                  initials={c?.initials ?? r.name.slice(0, 2)}
                  logoPath={c?.logo_path}
                  size="lg"
                />
              }
              name={c?.short_name?.trim() || c?.name || r.name}
              palette={r.palette}
              line={lookLine(r.colours, r.style) || "Colours unclear"}
              compact={compact}
            />
          );
        })}
        {missingPictures.map((c) => (
          <Row
            key={c.id}
            avatar={<BrandAvatar initials={c.initials} logoPath={c.logo_path} size="lg" />}
            name={c.short_name?.trim() || c.name}
            palette={[]}
            line="No pictures in the latest pull"
            muted
            compact={compact}
          />
        ))}
      </ul>
      {look.note && (
        <div className="mt-3 flex items-start gap-3 rounded-control bg-soft/60 px-4 py-3">
          <BlipIdle still className="mt-0.5 h-auto w-6 shrink-0" />
          <p className="text-body-sm">{look.note}</p>
        </div>
      )}
      {look.missing.length > 0 && (
        <p className="mt-2 text-small text-muted">
          Blip couldn’t work out all of this.{" "}
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 font-medium text-ink underline md:min-h-0"
          >
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

function Row({
  avatar,
  name,
  palette,
  line,
  highlight = false,
  muted = false,
  compact,
}: {
  avatar: React.ReactNode;
  name: string;
  palette: string[];
  line: string;
  highlight?: boolean;
  muted?: boolean;
  compact: boolean;
}) {
  return (
    <li
      className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 ${
        compact ? "" : "md:grid-cols-[auto_9rem_7rem_minmax(0,1fr)] md:gap-x-4"
      } ${highlight ? "rounded-control bg-soft/60 px-3" : "px-3"}`}
    >
      {avatar}
      <span className={`truncate text-body ${muted ? "text-muted" : ""}`}>{name}</span>
      <span
        aria-hidden="true"
        className={`col-start-2 flex h-7 w-28 overflow-hidden rounded-[4px] border border-line ${compact ? "" : "md:col-start-auto"}`}
      >
        {palette.slice(0, 4).map((hex) => (
          <span key={hex} className="flex-1" style={{ background: hex }} />
        ))}
      </span>
      <span
        className={`col-start-2 mono-label ${muted ? "text-muted" : "text-ink/70"} ${compact ? "" : "md:col-start-auto"}`}
      >
        {line}
        {palette.length > 0 && <span className="sr-only">. Colours {palette.join(", ")}</span>}
      </span>
    </li>
  );
}

/** "See their posts" → the Instagram page (competitors' posts). */
export function SeeTheirPosts({ to }: { to: string }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
    >
      See their posts
    </Link>
  );
}
