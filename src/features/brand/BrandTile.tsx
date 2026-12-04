// Brand page, refined (Figma 18i, 4 Dec 2026): a bento tile with its title (body font, sentence case: mono is
// only for hex codes), an optional count and icon actions (Edit, Copy, Download) with tooltips. At most one
// sentence of text inside. 18j: an empty tile is a dashed box with one line and one main action.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Tooltip } from "../../components/Tooltip";

export function Tile({
  label,
  count,
  actions,
  children,
  className = "",
}: {
  label: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      className={`flex min-w-0 flex-col rounded-card border border-line bg-surface p-5 md:p-6 ${className}`}
    >
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-body-sm font-medium">
          {label}
          {count !== undefined && <> · {count}</>}
        </h2>
        {actions && <div className="-my-2 -mr-2 flex items-center gap-1">{actions}</div>}
      </div>
      {/* 18i: the content fills the tile, so tiles in a row end together. */}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** An icon button with a tooltip (its label is the accessible name too). */
export function IconAction({
  label,
  icon,
  onClick,
  to,
  disabled = false,
}: {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  /** A page inside the app (react-router). */
  to?: string;
  disabled?: boolean;
}) {
  const cls =
    "inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink disabled:opacity-40 md:size-8";
  return (
    <Tooltip content={label}>
      {(t) =>
        to ? (
          <Link to={to} aria-label={label} aria-describedby={t["aria-describedby"]} className={cls}>
            {icon}
          </Link>
        ) : (
          <button
            type="button"
            aria-label={label}
            aria-describedby={t["aria-describedby"]}
            onClick={onClick}
            disabled={disabled}
            className={cls}
          >
            {icon}
          </button>
        )
      }
    </Tooltip>
  );
}

/** 18j: an empty tile's dashed box: what's missing, one line, and its main action (sometimes a second). */
export function EmptyBox({
  title,
  text,
  actions,
  className = "",
}: {
  title: string;
  text: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex-1 rounded-control border border-dashed border-line-dash p-4 ${className}`}
    >
      <p className="text-body-sm font-medium">{title}</p>
      <p className="mt-1 text-small text-muted">{text}</p>
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
