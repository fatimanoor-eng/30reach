import { Check, Plus } from "lucide-react";
import { type Brand, compareColor, isBlocked, type CompareColor } from "../lib/brand-selection";
import { useBrandSelection } from "../lib/brand-selection-context";
import { Avatar } from "./Avatar";
import { BrandAvatar } from "./BrandAvatar";
import { Tooltip } from "./Tooltip";
import { YouPill } from "./YouPill";

/** Avatar colour on a lit (ink) pill = the brand's compare colour. 1st is ink, so its avatar is white. */
const avatarTone: Record<CompareColor, "white" | "pop" | "blue" | "fresh"> = {
  ink: "white",
  pop: "pop",
  blue: "blue",
  fresh: "fresh",
};

/**
 * Pill avatar: 28 px, normal tracking, semibold; at most 2 capitals (avatarText: "Hi" → "HI", "WW" stays),
 * so wide initials keep room each side. Text stays at the 11 px minimum (text-label).
 */
const PILL_AVATAR = "size-7";

const pillBase =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border pr-3 pl-1.5 text-body-sm transition-colors md:h-9";
const pillOff = "border-line bg-surface text-ink hover:border-ink/30";
const pillOn = "border-ink bg-ink text-white";

/**
 * Brand pills (DESIGN_SYSTEM › Brand pill). Selection is shared across Overview, Instagram and TikTok.
 * Mobile: one row that scrolls sideways. Tablet/desktop: wraps.
 */
export function BrandPills({ brands }: { brands: Brand[] }) {
  const { selected, max, toggle, clear } = useBrandSelection();
  const all = selected.length === 0;

  return (
    <div
      role="group"
      aria-label="Brands"
      // `relative`: absolutely positioned children stay inside the scroller (see TopPostsCard).
      className="relative -mx-4 flex [scrollbar-width:none] items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
    >
      <button
        type="button"
        aria-pressed={all}
        onClick={clear}
        className={`${pillBase} ${all ? pillOn : pillOff}`}
      >
        <Avatar initials="All" tone="all" className={PILL_AVATAR} />
        All brands
      </button>

      {brands.map((brand) => {
        const color = compareColor(selected, brand.id);
        const blocked = isBlocked(selected, brand.id, max);
        return (
          <Tooltip
            key={brand.id}
            enabled={blocked}
            content={`Compare up to ${max} brands`}
            className="shrink-0"
          >
            {(tip) => (
              <button
                type="button"
                aria-pressed={color !== null}
                aria-disabled={blocked || undefined}
                aria-describedby={tip["aria-describedby"] || undefined}
                onClick={(e) => (blocked ? tip.onToggle(e) : toggle(brand.id))}
                className={`${pillBase} ${color ? pillOn : pillOff} ${blocked ? "cursor-not-allowed opacity-40 hover:border-line" : ""}`}
              >
                <BrandAvatar
                  initials={brand.initials}
                  logoPath={brand.logo_path}
                  tone={color ? avatarTone[color] : "brand"}
                  ring={color ? avatarTone[color] : null}
                  className={PILL_AVATAR}
                />
                {brand.name}
                {/* Self-audit (06f): the client is the first chip, tagged YOU (Flash on the lit pill). */}
                {brand.isSelf && <YouPill onInk={!!color} />}
                {color ? (
                  <Check size={16} aria-hidden="true" />
                ) : (
                  <Plus size={16} aria-hidden="true" className="text-muted" />
                )}
              </button>
            )}
          </Tooltip>
        );
      })}

      {!all && (
        <button
          type="button"
          onClick={clear}
          className="min-h-11 shrink-0 px-2 text-body-sm text-blue hover:underline md:min-h-9"
        >
          Clear
        </button>
      )}
    </div>
  );
}
