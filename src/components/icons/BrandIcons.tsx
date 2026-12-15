import type { SVGProps } from "react";
import { PLATFORM_MARKS } from "./platform-marks";

/*
 * Platform brand marks (UI fixes, 25 Nov 2026): the real logos, monochrome (currentColor), drawn at the
 * same optical size as the Lucide line icons next to them. Same API as a Lucide icon: `size`, className,
 * aria-hidden by default.
 *
 * Sources and licences:
 * - Instagram, TikTok, Facebook, X, YouTube, Pinterest, Reddit: Simple Icons 16.38.1 (CC0-1.0),
 *   https://simpleicons.org. The paths come from each brand's own logo files.
 * - LinkedIn: Bootstrap Icons 1.13.1 "linkedin" (MIT License, Copyright (c) 2019-2024 The Bootstrap
 *   Authors, https://github.com/twbs/icons/blob/main/LICENSE). Simple Icons no longer ships LinkedIn.
 * The logos stay trademarks of their owners. We only use them to name the platform, unaltered, in one
 * colour (every brand's guidelines allow a black / white mark), never as our own branding.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, "viewBox"> & { size?: number | string };

/**
 * The marks fill their whole artboard; Lucide icons leave ~2-3 px of air in 24. Padding the viewBox
 * (artboard × 1.25) puts the logo at 80 % of the box, so a 16 px mark sits like a 16 px line icon.
 */
function base({ size = 24, className = "", ...props }: IconProps, artboard: number) {
  const pad = artboard / 8;
  return {
    width: size,
    height: size,
    viewBox: `${-pad} ${-pad} ${artboard + 2 * pad} ${artboard + 2 * pad}`,
    fill: "currentColor",
    "aria-hidden": true,
    focusable: false,
    className: `icon ${className}`,
    ...props,
  };
}

/** Instagram glyph. */
export function InstagramIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d={PLATFORM_MARKS.instagram.d} />
    </svg>
  );
}

/** TikTok note. */
export function TikTokIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d={PLATFORM_MARKS.tiktok.d} />
    </svg>
  );
}

/** LinkedIn “in” mark (Bootstrap Icons, MIT: Simple Icons removed LinkedIn at its request). */
export function LinkedInIcon(props: IconProps) {
  return (
    <svg {...base(props, 16)}>
      <path d="M0 1.146C0 .513.526 0 1.175 0h13.65C15.474 0 16 .513 16 1.146v13.708c0 .633-.526 1.146-1.175 1.146H1.175C.526 16 0 15.487 0 14.854zm4.943 12.248V6.169H2.542v7.225zm-1.2-8.212c.837 0 1.358-.554 1.358-1.248-.015-.709-.52-1.248-1.342-1.248S2.4 3.226 2.4 3.934c0 .694.521 1.248 1.327 1.248zm4.908 8.212V9.359c0-.216.016-.432.08-.586.173-.431.568-.878 1.232-.878.869 0 1.216.662 1.216 1.634v3.865h2.401V9.25c0-2.22-1.184-3.252-2.764-3.252-1.274 0-1.845.7-2.165 1.193v.025h-.016l.016-.025V6.169h-2.4c.03.678 0 7.225 0 7.225z" />
    </svg>
  );
}

/** Facebook “f” logo. */
export function FacebookIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d={PLATFORM_MARKS.facebook.d} />
    </svg>
  );
}

/** X logo. */
export function XIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d={PLATFORM_MARKS.x.d} />
    </svg>
  );
}

/** YouTube play button. */
export function YouTubeIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

/** Pinterest “P” badge (coming-later platform, Slice 17d). */
export function PinterestIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z" />
    </svg>
  );
}

/** Reddit Snoo badge (Community, Slice 19). */
export function RedditIcon(props: IconProps) {
  return (
    <svg {...base(props, 24)}>
      <path d={PLATFORM_MARKS.reddit.d} />
    </svg>
  );
}
