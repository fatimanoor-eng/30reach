// `review-public` Edge Function (Review Part 2, 11 Dec 2026): everything a client does on the review link
// /r/{token}, with no login. Clients never touch the tables; this function (service role) checks the token first.
//
// POST { action: "load", token, opened?, name?, preview? } →
//   200 { link: { name, expires_at, reviewer_name }, client: { name, handles, logo, wordmark, website, bio },
//         posts: [...] }
//       Only this link's posts that are in review, with their comments; files as signed URLs (1 hour), never
//       their storage paths.
//       Round A (14 Dec 2026): `opened: true` (the page's first load, not its hourly reload) records
//       review_links.client_opened_at / client_opened_name, unless `preview: true` comes from a signed-in team
//       member ("Preview as client"). A failed record never fails the load.
//       Overnight 1.3 (15 Dec 2026): that team preview on a link still in Round 1 (internal) shows the posts in review
//       that aren't sent yet, and says `preview: "draft"`. Comments and decisions still need a client round.
//       Round B1 (14 Dec 2026): a post's platforms, formats, captions, poll / thread / link and status come from its
//       versions (review_versions); `own_media` lists the versions with their own media. B2 sends the versions.
//       Round B2 (14 Dec 2026): each post also has `kind` (profile setup items: images tagged with `part`) and `versions`
//       (each platform's status, who decided and when, and its updated_at, which `decide` sends back).
// POST { action: "profile", token, platform, preview? }
//   → 200 { pulled_at, followers, real: [...], approved: [...] }
//       Round F (15 Dec 2026): the profile grid for one platform, loaded when a profile screen first opens (so `load`
//       stays light). Only for a platform a post on this link has (in review and sent; a team preview of a link not
//       sent yet also sees unsent ones), else 404 post_not_found. `real`: up to 12 of the client's own pulled posts
//       (only the competitors.is_self row of the link's client, the newest done pull, thumbnails as signed URLs);
//       `approved`: covers of that client's Review posts approved on this platform on other links, going live
//       after that pull. Never another client's data (every query is filtered by the link's client_id).
// POST { action: "comment", token, post_id, name, body, slide?, pin_x?, pin_y?, box_w?, box_h?, view?, platform?,
//        website? }
//   → 200 { comment }   (platform: the tab it was left on)
//       Round C (15 Dec 2026): a note can be a box (pin = its top-left corner, box_w / box_h in %), and says the view
//       it was left on. It belongs to the link's current round (the database sets it).
// Round C: the client sees only the posts the team has sent (sent_at), and only the notes clientNotes() allows:
//   client rounds up to the current one (earlier ones read-only on the page), never internal ones, never hidden
//   ones, replies only under a shown note. Each note has `round` (its number) and `current`.
// POST { action: "decide", token, post_id, name, decision: "approved" | "changes", platform, seen, note?, slide?,
//        pin_x?, pin_y?, website? }
//   → 200 { post: { client_status, decided_by_name, decided_at, changed_after_approval, versions }, comment | null }
//       Round B2: `platform` is one platform's version, or "all" (approving only, the versions not approved yet).
//       `seen` = platform → the updated_at the client saw; if any of the versions decided on changed since → 409.
//       "changes" needs a note: it is saved as the client's comment on that platform.
//
// Polish round (16 Dec 2026, 20261227230000_review_polish.sql):
//   `load`, `comment` and `decide` take `note_key` (this device's random key, kept in the browser). A note saved with
//   it stores sha256(key) (never sent back); `load` marks the notes this device wrote `mine: true`. A note says
//   `edited_at` once changed. Each version can have `sound` (TikTok's sound line); a post's `sound` is TikTok's.
// POST { action: "edit_note", token, note_id, note_key, body } → 200 { comment }
// POST { action: "delete_note", token, note_id, note_key }     → 200 { deleted: note_id }
//       Only the device's own client note (not a reply), in the link's current round, not resolved, and only until
//       the team replies: else 403 { error: "not_yours" } or 409 { error: "locked" }. 404 note_not_found when the
//       note isn't on a post the client sees on this link.
//
//   400 { error: "bad_request", field }   a field is missing, too long or not the right kind; a platform the post
//                                         doesn't have (field "platform")
//   404 { error: "link_ended" }           no such token, revoked or expired (the same answer for all three)
//       Round E (15 Dec 2026): `load` on a revoked or expired link also sends { link: { name }, client: { name,
//       logo, wordmark } } for the 23i page (both logos, "New review link please: Week 4"). Never posts or notes.
//   404 { error: "post_not_found" }       the post isn't on this link (or isn't in review)
//   409 { error: "stale" }                the team changed the version (or it was decided) since the page loaded
//   429 { error: "slow_down" }            more than 10 client comments on this link in the last minute
//
// Who can call it: anyone with the link (verify_jwt = false, auth "none"); the token is the key: 32 random bytes.
// Abuse: the token is checked on every call, a hidden field ("website") a person never fills in (filled → 200
// with nothing saved), length caps on names and comments, and the per-link minute limit.
import { createContextClient, verifyAuth } from "npm:@supabase/server@1.9.2/core";
import { json, readJson, type SupabaseClient, withSupabase } from "../_shared/server.ts";
import { decideTargets, staleVersions } from "../_shared/review-versions.ts";
import { type GridDb, loadGridData } from "../_shared/profile-grid.ts";
import {
  byGoLive,
  canChangeNote,
  clientNotes,
  keyHash,
  markMine,
  withClient,
  type LinkRow,
  linkOpen,
  MEDIA_URL_SECONDS,
  mediaPaths,
  overLimit,
  parseRequest,
  postFromVersions,
  publicMedia,
  shouldStampOpened,
  type NoteRow,
  type RoundRow,
  type StoredMedia,
  type VersionRow,
  versionPaths,
} from "./logic.ts";

const BUCKET = "review-media";
const COMMENT_COLUMNS =
  "id, post_id, author_name, author_kind, body, slide, pin_x, pin_y, box_w, box_h, view, platform, parent_id, round_id, hidden_from_client, resolved_at, created_at, edited_at, client_key_hash";
const VERSION_COLUMNS =
  "platform, format, caption, media, poll, thread, link, sound, status, decided_by_name, decided_at, changed_after_approval, position, updated_at";
const POST_COLUMNS = `id, title, caption, media, goes_live_at, kind, created_at, versions:review_versions(${VERSION_COLUMNS})`;

type PostRow = {
  id: string;
  title: string | null;
  caption: string;
  media: StoredMedia[];
  goes_live_at: string | null;
  kind: "post" | "profile";
  created_at: string;
  versions: VersionRow[];
};

const ended = () => json({ error: "link_ended" }, 404);

/** The link with this token (open or not), or null when there is none. */
async function findLink(admin: SupabaseClient, token: string) {
  const { data } = await admin
    .from("review_links")
    .select("id, client_id, name, expires_at, revoked_at, current_round_id, reviewer_name")
    .eq("share_token", token)
    .maybeSingle();
  return (data ?? null) as (LinkRow & { reviewer_name?: string | null }) | null;
}

/**
 * Round E (23i): an ended link's page shows both logos and asks for a new link by name, so `load` on a revoked or
 * expired link also sends the link's name and the client's name and logos. Nothing else (no posts, no notes, no
 * dates). A token that never existed gets the bare answer.
 */
async function endedLoad(admin: SupabaseClient, link: LinkRow) {
  const brand = await clientBrand(admin, link.client_id).catch(() => null);
  return json(
    {
      error: "link_ended",
      link: { name: link.name },
      ...(brand
        ? { client: { name: brand.name, logo: brand.logo, wordmark: brand.wordmark } }
        : {}),
    },
    404,
  );
}

/** A post on this link that the client may see (in review and sent), with its versions, or null. */
async function postOnLink(admin: SupabaseClient, link: LinkRow, postId: string) {
  const { data } = await admin
    .from("review_posts")
    .select(`id, versions:review_versions(${VERSION_COLUMNS})`)
    .eq("id", postId)
    .eq("review_link_id", link.id)
    .eq("status", "in_review")
    .not("sent_at", "is", null)
    .maybeSingle();
  return (data ?? null) as { id: string; versions: VersionRow[] } | null;
}

/** Client comments on this link in the last minute. */
async function recentClientComments(admin: SupabaseClient, link: LinkRow): Promise<number> {
  const { data: posts } = await admin
    .from("review_posts")
    .select("id")
    .eq("review_link_id", link.id);
  const ids = ((posts ?? []) as { id: string }[]).map((p) => p.id);
  if (!ids.length) return 0;
  const { count } = await admin
    .from("review_comments")
    .select("id", { count: "exact", head: true })
    .in("post_id", ids)
    .eq("author_kind", "client")
    .gte("created_at", new Date(Date.now() - 60_000).toISOString());
  return count ?? 0;
}

/** Is the caller a signed-in team member? Same rule as RLS: is_team() run as the caller. */
async function callerIsTeam(req: Request): Promise<boolean> {
  try {
    const { data: auth, error } = await verifyAuth(req, { auth: "user" });
    if (error || !auth?.token) return false;
    const supabase = createContextClient({ auth: { token: auth.token } });
    const { data } = await supabase.rpc("is_team");
    return data === true;
  } catch {
    return false;
  }
}

/** "The client opened it" (now, and the name they gave on that device, if any). */
async function stampOpened(admin: SupabaseClient, link: LinkRow, name: string | null) {
  const { error } = await admin
    .from("review_links")
    .update({ client_opened_at: new Date().toISOString(), client_opened_name: name })
    .eq("id", link.id);
  if (error) console.error("review-public opened stamp failed");
}

async function signed(admin: SupabaseClient, bucket: string, paths: string[]) {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const { data } = await admin.storage.from(bucket).createSignedUrls(paths, MEDIA_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

/**
 * The client's name, website, bio and logos as the page shows them: the square logo (the brand's first logo, else
 * the client's own) and, Round E, the wide logo (wordmark), both as signed URLs.
 */
async function clientBrand(admin: SupabaseClient, clientId: string) {
  const [client, logos] = await Promise.all([
    admin
      .from("clients")
      .select("name, short_name, website, logo_path, wordmark_path, bio")
      .eq("id", clientId)
      .maybeSingle(),
    admin
      .from("brand_assets")
      .select("bucket, path")
      .eq("client_id", clientId)
      .eq("kind", "logo")
      .order("position")
      .order("created_at")
      .limit(1),
  ]);
  const c = (client.data ?? {}) as {
    name?: string;
    short_name?: string | null;
    website?: string | null;
    logo_path?: string | null;
    wordmark_path?: string | null;
    bio?: string | null;
  };
  const brandLogo = ((logos.data ?? []) as { bucket: string; path: string }[])[0];
  const logoBucket = brandLogo?.bucket ?? (c.logo_path ? "client-logos" : null);
  const logoPath = brandLogo?.path ?? c.logo_path ?? null;
  const [logo, wordmark] = await Promise.all([
    logoBucket && logoPath
      ? signed(admin, logoBucket, [logoPath]).then((m) => m.get(logoPath) ?? null)
      : null,
    c.wordmark_path
      ? signed(admin, "client-logos", [c.wordmark_path]).then(
          (m) => m.get(c.wordmark_path!) ?? null,
        )
      : null,
  ]);
  return {
    name: c.short_name?.trim() || c.name || "",
    logo,
    wordmark,
    website: c.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || null,
    // Round D: the bio for the profile previews (cut per platform in the page).
    bio: c.bio?.trim() || null,
  };
}

async function load(
  admin: SupabaseClient,
  link: LinkRow & { reviewer_name?: string | null },
  rounds: RoundRow[],
  teamPreview: boolean,
  myHash: string | null,
) {
  // Overnight 1.3: a signed-in team member's "Preview as client" on a link not sent yet (Round 1) sees the posts
  // that would be sent (in review, not sent yet), marked `preview: "draft"`; the page saves nothing from it.
  const draft = teamPreview && !withClient(rounds, link.current_round_id ?? null);
  const postQuery = admin
    .from("review_posts")
    .select(POST_COLUMNS)
    .eq("review_link_id", link.id)
    .eq("status", "in_review");
  const [brand, platforms, posts] = await Promise.all([
    clientBrand(admin, link.client_id),
    admin
      .from("client_platforms")
      .select("platform, account_handle")
      .eq("client_id", link.client_id),
    draft ? postQuery : postQuery.not("sent_at", "is", null),
  ]);
  if (posts.error) throw new Error("posts");
  // Round C: nothing while the link is internal (sent posts always have a client round; this is the backstop).
  const rows =
    draft || withClient(rounds, link.current_round_id ?? null)
      ? ((posts.data ?? []) as PostRow[]).sort(byGoLive)
      : [];

  const ids = rows.map((p) => p.id);
  const comments = ids.length
    ? await admin
        .from("review_comments")
        .select(COMMENT_COLUMNS)
        .in("post_id", ids)
        .order("created_at")
    : { data: [], error: null };
  if (comments.error) throw new Error("comments");
  // Round C: only what the client may see (never internal or hidden notes), decided here, not in the browser.
  // Polish round: never the key's hash; `mine` on the notes this device wrote.
  const visible = clientNotes(
    (comments.data ?? []) as (NoteRow & { post_id: string; client_key_hash: string | null })[],
    rounds,
    link.current_round_id ?? null,
  ).map((c) => markMine(c, myHash));
  const byPost = new Map<string, unknown[]>();
  for (const c of visible) byPost.set(c.post_id, [...(byPost.get(c.post_id) ?? []), c]);

  const urls = await signed(
    admin,
    BUCKET,
    rows.flatMap((p) => [
      ...mediaPaths({ media: p.media, thread: [] }),
      ...versionPaths(p.versions ?? []),
    ]),
  );

  const handles: Record<string, string> = {};
  for (const row of (platforms.data ?? []) as {
    platform: string;
    account_handle: string | null;
  }[]) {
    const h = row.account_handle?.replace(/^@/, "").trim();
    if (h) handles[row.platform] = h;
  }

  return {
    ...(draft ? { preview: "draft" } : {}),
    // Round E: the reviewer's name ("Hi Doug", the initials in the top bar), set by the team.
    link: {
      name: link.name,
      expires_at: link.expires_at,
      reviewer_name: link.reviewer_name?.trim() || null,
    },
    client: { ...brand, handles },
    posts: rows.map((p) => {
      const { own, thread, ...fromVersions } = postFromVersions(p.versions ?? []);
      return {
        id: p.id,
        title: p.title,
        caption: p.caption,
        media: p.media.map((m, i) => publicMedia(m, `${p.id}:${i}`, urls)),
        goes_live_at: p.goes_live_at,
        kind: p.kind ?? "post",
        ...fromVersions,
        thread: thread.map((part, n) => ({
          text: part.text,
          media: part.media.map((m, i) => publicMedia(m, `${p.id}:t${n}:${i}`, urls)),
        })),
        own_media: Object.fromEntries(
          own.map((o) => [
            o.platform,
            o.media.map((m, i) => publicMedia(m, `${p.id}:${o.platform}:${i}`, urls)),
          ]),
        ),
        comments: byPost.get(p.id) ?? [],
      };
    }),
  };
}

/** The link's rounds (Round C). */
async function linkRounds(admin: SupabaseClient, link: LinkRow): Promise<RoundRow[]> {
  const { data, error } = await admin
    .from("review_rounds")
    .select("id, number, kind")
    .eq("link_id", link.id);
  if (error) throw new Error("rounds");
  return (data ?? []) as RoundRow[];
}

type Mark = {
  slide: number;
  pin: { x: number; y: number } | null;
  box: { w: number; h: number } | null;
  view: string | null;
};

/** The client's note, in the link's current round (set by the database), shaped as load shows it. */
async function addComment(
  admin: SupabaseClient,
  link: LinkRow,
  postId: string,
  name: string,
  body: string,
  mark: Mark,
  rounds: RoundRow[],
  platform: string | null,
  myHash: string | null,
) {
  const { data, error } = await admin
    .from("review_comments")
    .insert({
      post_id: postId,
      author_name: name,
      author_kind: "client",
      body,
      slide: mark.slide,
      pin_x: mark.pin?.x ?? null,
      pin_y: mark.pin?.y ?? null,
      box_w: mark.box?.w ?? null,
      box_h: mark.box?.h ?? null,
      view: mark.view,
      platform,
      created_by: null,
      client_key_hash: myHash,
    })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) throw new Error("comment");
  // The link is with the client (checked before any write), so the new note is shown; shaped as load shows it.
  const [shown] = clientNotes(
    [data as NoteRow & { client_key_hash: string | null }],
    rounds,
    link.current_round_id ?? null,
  );
  return shown ? markMine(shown, myHash) : null;
}

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const parsed = parseRequest(await readJson(req));
    if ("error" in parsed) return json(parsed, 400);
    const admin = ctx.supabaseAdmin;

    try {
      const found = await findLink(admin, parsed.token);
      if (!found) return ended();
      if (!linkOpen(found)) return parsed.action === "load" ? endedLoad(admin, found) : ended();
      const link = found;
      const rounds = await linkRounds(admin, link);
      // Polish round: the device's note key, hashed (its own notes: `mine`, and only it may change them).
      const myHash = "noteKey" in parsed && parsed.noteKey ? await keyHash(parsed.noteKey) : null;
      if (parsed.action === "load") {
        const team = parsed.preview ? await callerIsTeam(req) : false;
        const [body] = await Promise.all([
          load(admin, link, rounds, team, myHash),
          shouldStampOpened(parsed, async () => team)
            .then((stamp) => (stamp ? stampOpened(admin, link, parsed.name) : undefined))
            .catch(() => console.error("review-public opened stamp failed")),
        ]);
        return json(body);
      }
      if (parsed.action === "profile") {
        const draft =
          !withClient(rounds, link.current_round_id ?? null) &&
          parsed.preview &&
          (await callerIsTeam(req));
        if (!draft && !withClient(rounds, link.current_round_id ?? null))
          return json({ error: "post_not_found" }, 404);
        const onLink = admin
          .from("review_posts")
          .select("id, versions:review_versions!inner(platform)")
          .eq("review_link_id", link.id)
          .eq("status", "in_review")
          .eq("versions.platform", parsed.platform)
          .limit(1);
        const has = await (draft ? onLink : onLink.not("sent_at", "is", null));
        if (has.error) throw new Error("profile post");
        if (!(has.data ?? []).length) return json({ error: "post_not_found" }, 404);
        return json(
          await loadGridData(admin as unknown as GridDb, (b, p) => signed(admin, b, p), {
            clientId: link.client_id,
            platform: parsed.platform,
            excludeLink: link.id,
          }),
        );
      }

      // Round C: writes only while the link is with the client, checked before anything is saved.
      if (!withClient(rounds, link.current_round_id ?? null))
        return json({ error: "post_not_found" }, 404);

      // Polish round: the client edits or deletes one of their own notes.
      if (parsed.action === "edit_note" || parsed.action === "delete_note") {
        const { data: note, error } = await admin
          .from("review_comments")
          .select(`${COMMENT_COLUMNS}`)
          .eq("id", parsed.noteId)
          .maybeSingle();
        if (error) throw new Error("note");
        const row = note as
          | (NoteRow & {
              post_id: string;
              author_kind: "team" | "client";
              client_key_hash: string | null;
              resolved_at: string | null;
            })
          | null;
        // The note must be on a post the client sees on this link.
        if (!row || !(await postOnLink(admin, link, row.post_id)))
          return json({ error: "note_not_found" }, 404);
        const { data: replies, error: repliesError } = await admin
          .from("review_comments")
          .select("author_kind")
          .eq("parent_id", row.id);
        if (repliesError) throw new Error("note replies");
        const may = canChangeNote(
          row,
          myHash!,
          link.current_round_id ?? null,
          (replies ?? []) as { author_kind: "team" | "client" }[],
        );
        if (may === "not_yours") return json({ error: "not_yours" }, 403);
        if (may === "locked") return json({ error: "locked" }, 409);
        if (parsed.action === "delete_note") {
          const { error: deleteError } = await admin
            .from("review_comments")
            .delete()
            .eq("id", row.id);
          if (deleteError) throw new Error("delete note");
          return json({ deleted: row.id });
        }
        const { data: saved, error: editError } = await admin
          .from("review_comments")
          .update({ body: parsed.body, edited_at: new Date().toISOString() })
          .eq("id", row.id)
          .select(COMMENT_COLUMNS)
          .single();
        if (editError) throw new Error("edit note");
        const [shown] = clientNotes(
          [saved as NoteRow & { client_key_hash: string | null }],
          rounds,
          link.current_round_id ?? null,
        );
        return json({ comment: shown ? markMine(shown, myHash) : null });
      }

      const post = await postOnLink(admin, link, parsed.postId);
      if (!post) return json({ error: "post_not_found" }, 404);
      // The hidden field was filled in: looks done, nothing saved.
      if (parsed.trap) return json({ comment: null, post: null });

      const writesComment = parsed.action === "comment" || parsed.decision === "changes";
      if (writesComment && overLimit(await recentClientComments(admin, link)))
        return json({ error: "slow_down" }, 429);

      const versions = post.versions ?? [];
      if (parsed.action === "comment") {
        // A platform the post doesn't have is dropped (the note stays on the post).
        const platform =
          parsed.platform && versions.some((v) => v.platform === parsed.platform)
            ? parsed.platform
            : null;
        return json({
          comment: await addComment(
            admin,
            link,
            post.id,
            parsed.name,
            parsed.body,
            parsed,
            rounds,
            platform,
            myHash,
          ),
        });
      }

      const targets = decideTargets(versions, parsed.platform, parsed.decision);
      if ("error" in targets) return json({ error: "bad_request", field: targets.error }, 400);
      if (staleVersions(versions, targets.platforms, parsed.seen).length)
        return json({ error: "stale" }, 409);

      const decidedAt = new Date().toISOString();
      // One update per version, each only if it is still what the client saw (a team save in between → stale).
      for (const platform of targets.platforms) {
        const { data, error } = await admin
          .from("review_versions")
          .update({
            status: parsed.decision,
            decided_by_name: parsed.name,
            decided_at: decidedAt,
            changed_after_approval: false,
          })
          .eq("post_id", post.id)
          .eq("platform", platform)
          .eq("updated_at", versions.find((v) => v.platform === platform)!.updated_at)
          .select("platform");
        if (error) throw new Error("decide");
        if (!data?.length) return json({ error: "stale" }, 409);
      }
      // The note only once the decision is in (a stale answer saves nothing).
      const comment = parsed.note
        ? await addComment(
            admin,
            link,
            post.id,
            parsed.name,
            parsed.note,
            parsed,
            rounds,
            parsed.platform === "all" ? null : parsed.platform,
            myHash,
          )
        : null;
      const { data, error } = await admin
        .from("review_versions")
        .select(VERSION_COLUMNS)
        .eq("post_id", post.id);
      if (error) throw new Error("decide");
      const {
        client_status,
        decided_by_name,
        decided_at,
        changed_after_approval,
        versions: now,
      } = postFromVersions((data ?? []) as VersionRow[]);
      return json({
        post: { client_status, decided_by_name, decided_at, changed_after_approval, versions: now },
        comment,
      });
    } catch (err) {
      console.error(`review-public ${parsed.action} failed (${(err as Error).message})`);
      return json({ error: "failed" }, 500);
    }
  }),
};
