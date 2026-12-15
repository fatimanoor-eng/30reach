import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { RequireTeam } from "../features/auth/RequireTeam";
import { SignInPage } from "../features/auth/SignInPage";
import { WelcomePage } from "../features/auth/WelcomePage";
import { WrongAccountPage } from "../features/auth/WrongAccountPage";
import { MorePage } from "../features/more/MorePage";
import { AccessRemovedPage } from "../features/auth/AccessRemovedPage";
import { NotFoundPage } from "../features/NotFoundPage";
import { OverviewPage } from "../features/overview/OverviewPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { CalendarPage } from "../features/calendar/CalendarPage";
import { IdeasPage } from "../features/ideas/IdeasPage";
import { BrandPage } from "../features/brand/BrandPage";
import { CommunityPage } from "../features/community/CommunityPage";
import { ReportPage } from "../features/community/report/ReportPage";
import { BlipChatRoute } from "../features/studio/BlipChatPage";
import { BlipChatsPage } from "../features/studio/BlipChatsPage";
import { PostMaker } from "../features/studio/PostMaker";
import { PostsPage } from "../features/studio/PostsPage";
import { StudioNewPage } from "../features/studio/StudioNewPage";
import { StudioPage } from "../features/studio/StudioPage";
import { ReviewHomePage } from "../features/review/home/ReviewHomePage";
import { ReviewLinkPage } from "../features/review/home/ReviewLinkPage";
import { ReviewPage } from "../features/review/ReviewPage";
import { ClientReviewPage } from "../features/review/client/ClientReviewPage";
import { CompetitorsPage } from "../features/competitors/CompetitorsPage";
import { SocialPage } from "../features/social/SocialPage";
import { AppShell } from "./AppShell";
import { LastClientRedirect } from "./LastClientRedirect";
import { AddClientPage } from "../features/clients/AddClientPage";
import { ClientSettingsPage } from "../features/clients/ClientSettingsPage";
import { UsagePage } from "../features/usage/UsagePage";
import { NotificationsPage } from "../features/notifications/NotificationsPage";

/**
 * Dev-only routes. `import.meta.env.DEV` is replaced with `false` in production builds, so this
 * array is empty there and the gallery's dynamic import is dropped from the bundle entirely.
 */
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: "dev/components",
        // Lazy route: render nothing for the split second while the gallery chunk loads.
        HydrateFallback: () => null,
        lazy: () =>
          import("../features/dev/ComponentsGallery").then((m) => ({
            Component: m.ComponentsGallery,
          })),
      },
      {
        // Slice 5 test mode: one brand × one platform, 2-page cap (real Firecrawl credits).
        path: "dev/test-pull",
        HydrateFallback: () => null,
        lazy: () =>
          import("../features/dev/TestPullPage").then((m) => ({ Component: m.TestPullPage })),
      },
      {
        // Studio S1: every template × style at one size, with this client's brand; PNG per tile.
        path: "dev/studio",
        HydrateFallback: () => null,
        lazy: () =>
          import("../features/dev/StudioTemplatesPage").then((m) => ({
            Component: m.StudioTemplatesPage,
          })),
      },
      {
        // Studio spike (2 Dec): FLUX backgrounds, design as code, smart crop.
        path: "dev/studio-spike",
        HydrateFallback: () => null,
        lazy: () =>
          import("../features/dev/StudioSpikePage").then((m) => ({
            Component: m.StudioSpikePage,
          })),
      },
    ]
  : [];

/**
 * Everything inside the app shell — only for signed-in @breakthirty.com accounts. The client is in the
 * URL (/c/{slug}/…, Slice 17b); any address without one goes to your last client (LastClientRedirect).
 */
const appRoutes: RouteObject[] = [
  {
    path: "c/:clientSlug",
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="overview" replace /> },
      { path: "overview", element: <OverviewPage /> },
      { path: "instagram", element: <SocialPage key="instagram" platform="instagram" /> },
      { path: "tiktok", element: <SocialPage key="tiktok" platform="tiktok" /> },
      { path: "linkedin", element: <SocialPage key="linkedin" platform="linkedin" /> },
      { path: "facebook", element: <SocialPage key="facebook" platform="facebook" /> },
      { path: "x", element: <SocialPage key="x" platform="x" /> },
      { path: "youtube", element: <SocialPage key="youtube" platform="youtube" /> },
      {
        path: "competitors",
        element: <CompetitorsPage />,
      },
      { path: "calendar", element: <CalendarPage /> },
      { path: "ideas", element: <IdeasPage /> },
      { path: "brand", element: <BrandPage /> },
      { path: "studio", element: <StudioPage /> },
      { path: "studio/new", element: <StudioNewPage /> },
      // Design with Blip (2 Dec): conversations (19n / M28d) and the list behind "See all" (19m).
      { path: "studio/chat/:chatId", element: <BlipChatRoute /> },
      { path: "studio/chats", element: <BlipChatsPage /> },
      { path: "studio/posts", element: <PostsPage /> },
      { path: "studio/:visualId", element: <PostMaker /> },
      // Review (team only, like every route here). v2 Round A (Figma 24a / 24b): the links list, a link's posts,
      // the drafts, and the post editor inside a link ("new" = a new post). Both editor routes share a key, so a
      // draft saved into a link keeps the same editor (and what it knows about its uploads).
      { path: "review", element: <ReviewHomePage /> },
      { path: "review/drafts", element: <ReviewLinkPage key="drafts" drafts /> },
      // Round D: every phone kit screen side by side. Team only; no link in the sidebar or More.
      {
        path: "review/kits",
        lazy: () => import("../features/review/KitsPage").then((m) => ({ Component: m.KitsPage })),
      },
      { path: "review/drafts/:postId", element: <ReviewPage key="editor" drafts /> },
      { path: "review/:linkId", element: <ReviewLinkPage key="link" /> },
      { path: "review/:linkId/:postId", element: <ReviewPage key="editor" /> },
      { path: "community", element: <CommunityPage /> },
      // Community week report (Figma section 15): this week's draft, or a week by its Monday (YYYY-MM-DD).
      { path: "community/report", element: <ReportPage key="report" /> },
      { path: "community/report/:week", element: <ReportPage key="report" /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "client-settings", element: <ClientSettingsPage /> },
      { path: "usage", element: <UsagePage /> },
      { path: "more", element: <MorePage /> },
      { path: "notifications", element: <NotificationsPage /> },
      ...devRoutes,
      { path: "*", element: <NotFoundPage /> },
    ],
  },
  // Full screen, outside the shell (15b–15f), Slice 17c.
  { path: "add-client", element: <AddClientPage /> },
  { path: "*", element: <LastClientRedirect /> },
];

export const routes: RouteObject[] = [
  // Public: sign-in flow (01 / M01, 01b, 02)
  { path: "sign-in", element: <SignInPage /> },
  { path: "welcome", element: <WelcomePage /> },
  { path: "wrong-account", element: <WrongAccountPage /> },
  { path: "access-removed", element: <AccessRemovedPage /> },
  // Review Part 2 (22a / 22b / 22c): the client's review link. No login, no app shell; the token is the key.
  { path: "r/:token", element: <ClientReviewPage /> },
  // Protected
  { element: <RequireTeam />, children: appRoutes },
];

export const router = createBrowserRouter(routes);
