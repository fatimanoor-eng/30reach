import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { buttonClass } from "../../components/button-class";
import { useCompetitors } from "../../lib/useCompetitors";
import { useClientPath } from "../../lib/useClient";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import { LookError, useMakeLook, usePullLook } from "./look-api";
import { statsOutOfDate } from "./look-rules";
import type { LookState } from "./NextToCompetitors";
import { PageHeader } from "../../app/PageHeader";
import { Drawer } from "../../components/Drawer";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { plural } from "../../lib/format";
import { useClient } from "../../lib/useClient";
import { useClientDetails, useLogoUrl, usePlatformRows } from "../clients/clients-api";
import {
  BrandError,
  uploadFont,
  type SaveBrandInput,
  type ScanStepResult,
  scanErrorText,
  useAssetUrls,
  useBrand,
  useBrandAssets,
  useApplyChanges,
  useDiscardRescan,
  useRetryPhotos,
  useSaveBrand,
} from "./brand-api";
import {
  askToConfirm,
  type Brand,
  type BrandFont,
  type BrandFonts,
  type BrandPart,
  changesWaiting,
  hasVoice,
  listWords,
  readsInstagram,
  rescanStopped,
  scanCostLabel,
  isSetUp,
  openProblems,
  partsToConfirm,
  type Voice,
} from "./brand-rules";
import { ConfirmBar, ProblemsBar, RescanBar, ScanStatus } from "./BrandCheck";
import { BrandHistoryDrawer } from "./BrandHistoryDrawer";
import { WhatChangedDialog } from "./WhatChangedDialog";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { scanningHere, useBrandScan } from "./scan-context";
import { EditPillarsDrawer, EditRulesDrawer, EditVoiceDrawer } from "./BrandEditors";
import { BrandHero } from "./BrandHero";
import { TheirWebsite } from "./TheirWebsite";
import { BrandInAction } from "./BrandInAction";
import { AssetsBody, UploadPhotos } from "./BrandSections";
import {
  CompetitorsTile,
  DnaTile,
  PhotosTile,
  PillarsTile,
  RulesTile,
  VoiceTile,
} from "./BrandTiles";
import { fontFamilyFrom } from "./bento-rules";
import { BrandSetup } from "./BrandSetup";
import { EditLookDrawer } from "./EditLookDrawer";
import { starterLook } from "./starter-looks";
import { StarterLookPicker } from "./StarterLookPicker";
import { PhotoChoice } from "./PhotoChoice";
import { defaultPhotos, type PhotoSource } from "./brand-rules";
import { DesignDnaBody } from "./DesignDnaBody";
import { useDesignDna, useWriteDesignDna } from "./dna-api";

type Editor = "look" | "voice" | "pillars" | "rules" | "rules-new" | null;
type Section = "assets" | "dna" | null;

/**
 * Brand (B1 + B2; Figma 18a–18g, M26). Not set up → two ways in (18a): Find the brand (the scan, 18b) or a
 * starter look (18f). Set up → the brand page: hero in the client's colours and fonts, Voice, Photos &
 * assets, Rules, then Content pillars and Next to competitors (2 Dec order: what depends on a pull or on
 * their posts comes last, explained when there's none), and "Brand in action" beside them (sticky). After a scan, a dark bar asks
 * the team to confirm each part (18d: Fix / Looks right on each card) and a calm bar says what's missing
 * (18g), with each fix where it belongs. Phones (M26): the hero, then rows that open full-screen pages.
 * "Next to competitors" (B4), Scan again (B3) and Make a post (Studio) arrive with their slices.
 */
export function BrandPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const details = useClientDetails(clientId);
  const platforms = usePlatformRows(clientId);
  const brand = useBrand(clientId);
  const assets = useBrandAssets(clientId);
  // Design DNA (2 Dec, item 6): read on its own; written free by scan-site.
  const dna = useDesignDna(clientId);
  const writeDna = useWriteDesignDna(clientId);
  const save = useSaveBrand(clientId);
  const toast = useToast();
  const [picker, setPicker] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [section, setSection] = useState<Section>(null);
  const scan = useBrandScan();
  const retryPhotos = useRetryPhotos(clientId);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<BrandPart | "all" | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  // B3: Scan again (confirm first), 18h, and the history.
  const applyChanges = useApplyChanges(clientId);
  const discardRescan = useDiscardRescan(clientId);
  const [askAgain, setAskAgain] = useState(false);
  const [reviewClosedFor, setReviewClosedFor] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // 18j: their font isn't free → upload their own font file.
  const [uploadingFont, setUploadingFont] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  // B5: photos from the website, Instagram or both (null = the default for this client).
  const [photoPick, setPhotoPick] = useState<PhotoSource[] | null>(null);
  // B4: Next to competitors + pillar stats, from the latest real pull (made once per pull).
  const path = useClientPath();
  const pulls = useSavedPulls();
  const latestPull = pulls.data?.latest ?? null;
  const pullPosts = usePullPosts(latestPull?.id);
  const competitors = useCompetitors();
  const look = usePullLook(latestPull?.id);
  const makeLook = useMakeLook(latestPull?.id);
  const tried = useRef(new Set<string>());

  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo");
  const screenshot = (assets.data ?? []).find((a) => a.kind === "screenshot");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const logoUrl = (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null;

  const name = client.data?.name ?? "";
  const shortName = client.data?.short_name?.trim() || name;
  const instagram =
    platforms.data?.find((p) => p.platform === "instagram" && p.state === "on")?.account_handle ??
    null;
  const failed = client.isError || brand.isError || details.isError;
  const loading = !failed && (!clientId || brand.isPending || details.isPending);
  const b = brand.data;

  const lookInput = (only?: ("style" | "note" | "pillars")[]) =>
    clientId && latestPull && b && pullPosts.data && competitors.data
      ? {
          clientId,
          pullId: latestPull.id,
          posts: pullPosts.data,
          competitors: competitors.data,
          brand: b,
          photos,
          ...(only?.length ? { only } : {}),
        }
      : null;
  // The first time the page opens on a pull that hasn't been compared yet (not in the background).
  const canMake =
    isSetUp(b) &&
    !!latestPull &&
    look.data === null &&
    !!pullPosts.data &&
    !!competitors.data &&
    !!assets.data &&
    !makeLook.isPending;
  useEffect(() => {
    if (!canMake || !latestPull || tried.current.has(latestPull.id)) return;
    const input = lookInput();
    if (!input) return;
    tried.current.add(latestPull.id);
    makeLook.mutate(input);
    // lookInput reads the same data canMake checks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canMake, latestPull?.id]);
  const lookState: LookState = !latestPull
    ? pulls.isPending
      ? { kind: "making" }
      : { kind: "no_pull" }
    : look.data
      ? { kind: "ready", look: look.data }
      : makeLook.isError
        ? {
            kind: "failed",
            message:
              makeLook.error instanceof LookError && makeLook.error.code === "rate_limited"
                ? "Groq asked Blip to slow down. Try again in a minute."
                : "Blip couldn’t compare the looks right now.",
          }
        : { kind: "making" };
  const redoLook = (only?: ("style" | "note" | "pillars")[]) => {
    const input = lookInput(only ?? (look.data?.missing.length ? look.data.missing : undefined));
    if (input) makeLook.mutate(input);
  };
  const lookStale = !!look.data && !!b && statsOutOfDate(look.data, b.pillars);

  if (failed)
    return (
      <>
        <PageHeader title="Brand" />
        <LoadError
          title="Couldn’t load the brand"
          onRetry={() => {
            void brand.refetch();
            void details.refetch();
          }}
        />
      </>
    );

  if (loading)
    return (
      <>
        <PageHeader title="Brand" />
        <div aria-busy="true" aria-label="Loading the brand" className="flex flex-col gap-4">
          <SkeletonCard className="h-64" />
          <SkeletonCard className="h-48" />
        </div>
      </>
    );

  const d = details.data!;
  // A scan running or stopped part way (read before the isSetUp guard narrows `b`).
  const scanning = b?.status === "scanning" ? b : null;
  const setUp = isSetUp(b);
  const photoSources = photoPick ?? defaultPhotos(instagram);
  const owner = {
    id: clientId!,
    slug: client.data!.slug,
    shortName,
    website: d.website,
    instagram,
    photos: photoSources,
  };
  /** A stopped scan carries on with the photo choice it started with. */
  const ownerFor = (saved?: PhotoSource[]) => (saved ? { ...owner, photos: saved } : owner);
  const scanHere = scanningHere(scan.state, clientId);
  const problems = setUp ? openProblems(b, { photos: photos.length, logos: logos.length }) : [];
  const photosProblem = setUp ? b.scan?.problems?.find((p) => p.part === "photos") : undefined;
  const canRetryPhotos =
    !!instagram && !!photosProblem && photosProblem.reason !== "no_handle" && !photos.length;
  const toConfirm = setUp && b.source === "scan" ? partsToConfirm(b) : [];
  const waiting = setUp ? changesWaiting(b) : [];
  const waitingKey = setUp ? (b.pending?.finished_at ?? null) : null;
  const reviewOpen = waiting.length > 0 && reviewClosedFor !== waitingKey;
  const stoppedAgain = setUp && rescanStopped(b) && !scanHere;
  const site = d.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? "their website";

  function scanAgain() {
    if (!setUp) return;
    if (waiting.length) return setReviewClosedFor(null);
    if (rescanStopped(b)) return scan.startAgain(ownerFor(b.pending?.sources?.photos), b.pending);
    setAskAgain(true);
  }

  function applyPicked(use: string[]) {
    setApplyError(null);
    applyChanges.mutate(use, {
      onSuccess: (r) =>
        toast.show({
          title: r.applied.length ? "Brand updated" : "Kept the brand as it was",
          detail: r.applied.length
            ? `Used the new ${listWords(r.applied)}`
            : "Nothing from the new scan was used",
          pose: "success",
        }),
      onError: () => setApplyError("Couldn’t apply the changes. Please try again."),
    });
  }
  const photosNote = problems.find((p) => p.part === "photos")
    ? {
        text: problems.find((p) => p.part === "photos")!.note ?? "No photos yet.",
        onRetry: canRetryPhotos ? tryPhotosAgain : undefined,
        retrying: retryPhotos.isPending,
        error: photosError,
      }
    : undefined;

  /** The part as it is now, to confirm it unchanged ("Looks right"). */
  const asFound = (brand: Brand, part: BrandPart): SaveBrandInput =>
    part === "look"
      ? { part, value: { palette: brand.palette, fonts: brand.fonts as BrandFonts } }
      : part === "voice"
        ? { part, value: brand.voice as Voice }
        : part === "pillars"
          ? { part, value: brand.pillars }
          : { part: "rules" };

  async function confirm(parts: BrandPart[], key: BrandPart | "all") {
    if (!b) return;
    setConfirming(key);
    setConfirmError(null);
    const skipped: string[] = [];
    try {
      for (const part of parts) {
        if (part === "voice" && !hasVoice(b)) {
          skipped.push("Voice");
          continue;
        }
        await save.mutateAsync(asFound(b, part));
      }
      if (skipped.length) setConfirmError("Write the voice first, then confirm it.");
    } catch {
      setConfirmError("Couldn’t confirm. Please try again.");
    } finally {
      setConfirming(null);
    }
  }

  /** 18j: their own font file becomes the font where the scan found one that isn't free. */
  async function uploadTheirFont(file: File) {
    if (!b || !clientId) return;
    setFontError(null);
    setUploadingFont(true);
    try {
      const path = await uploadFont(clientId, file);
      const role = b.fonts.heading?.original ? "heading" : "body";
      const current = b.fonts[role];
      const font: BrandFont = {
        family: fontFamilyFrom(current?.original, file.name),
        weight: current?.weight ?? (role === "heading" ? 500 : 400),
        file: path,
      };
      await save.mutateAsync({
        part: "look",
        value: { palette: b.palette, fonts: { ...b.fonts, [role]: font } as BrandFonts },
      });
      toast.show({
        title: `Using ${font.family}`,
        detail: "Their own font, in previews, Studio and downloads",
        pose: "success",
      });
    } catch (e) {
      const code = e instanceof BrandError ? e.code : "";
      setFontError(
        code === "bad_font"
          ? "Use a .woff2, .woff, .ttf or .otf file."
          : code === "font_too_big"
            ? "Font files can be up to 1 MB."
            : code === "too_many_fonts"
              ? "Up to 4 font files per client."
              : "Couldn’t upload the font. Please try again.",
      );
    } finally {
      setUploadingFont(false);
    }
  }

  function tryPhotosAgain() {
    setPhotosError(null);
    retryPhotos.mutate(undefined, {
      onSuccess: (r) =>
        toast.show({
          title: r.found.photos ? "Photos added" : "Still no photos",
          detail: r.found.photos
            ? `${plural(r.found.photos, "photo")} from Instagram`
            : "Upload their own images instead",
          pose: r.found.photos ? "success" : "idle",
        }),
      onError: (r) =>
        setPhotosError(scanErrorText(r as unknown as ScanStepResult, d.website ?? "their website")),
    });
  }

  /** After a scan: Fix / Looks right on the tile until that part is confirmed (18d). */
  const checkFor = (part: BrandPart) =>
    askToConfirm(b, part)
      ? {
          onConfirm: () => void confirm([part], part),
          busy: confirming === part || confirming === "all",
          canConfirm: part !== "voice" || hasVoice(b),
        }
      : null;

  const pickLook = (lookId: Parameters<typeof starterLook>[0]) => {
    const look = starterLook(lookId);
    if (!look) return;
    setPickError(null);
    save.mutate(
      { part: "look", value: { palette: look.palette, fonts: look.fonts }, starter: look.id },
      {
        onSuccess: () => {
          setPicker(false);
          toast.show({
            title: `${look.name} look saved`,
            detail: "Customise colours and fonts any time",
            pose: "success",
          });
        },
        onError: () => setPickError("Couldn’t save the look. Please try again."),
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Brand"
        description={
          setUp
            ? undefined
            : "Studio and Blip use the brand for every post. Pick how to start; you can change it any time."
        }
        actions={
          setUp ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
                History
              </Button>
              <Button
                variant="secondary"
                onClick={scanAgain}
                disabled={!d.website || scanHere}
                title={d.website ? undefined : "Add their website in Client settings first"}
              >
                {scanHere ? "Scanning…" : "Scan again"}
              </Button>
              <Link to={path("/studio")} className={buttonClass("primary")}>
                Make a post
              </Link>
            </div>
          ) : undefined
        }
      />

      {!setUp && scanning ? (
        <ScanStatus
          running={scanHere}
          name={shortName}
          onShow={scan.showCard}
          onContinue={() => scan.start(ownerFor(scanning.scan?.sources?.photos), scanning.scan)}
          onStartOver={() => setPicker(true)}
        />
      ) : !setUp ? (
        <BrandSetup
          name={shortName}
          website={d.website}
          instagram={instagram}
          brandName={shortName}
          logoUrl={logoUrl}
          onSeeLooks={() => setPicker(true)}
          onFind={() => scan.start(owner)}
          finding={scanHere}
          photos={photoSources}
          onPhotosChange={setPhotoPick}
        />
      ) : (
        <div className="flex flex-col gap-4 md:gap-6">
          {(stoppedAgain || (waiting.length > 0 && !reviewOpen)) && (
            <RescanBar
              waiting={stoppedAgain ? null : waiting.length}
              onReview={() => setReviewClosedFor(null)}
              onCarryOn={() => scan.startAgain(ownerFor(b.pending?.sources?.photos), b.pending)}
              onDiscard={() => discardRescan.mutate()}
              busy={discardRescan.isPending}
            />
          )}
          {toConfirm.length > 0 && (
            <ConfirmBar
              confirmed={{
                look: !!b.confirmed.look,
                voice: !!b.confirmed.voice,
                pillars: !!b.confirmed.pillars,
                rules: !!b.confirmed.rules,
              }}
              onConfirmAll={() => void confirm(toConfirm, "all")}
              busy={confirming !== null}
              error={confirmError}
            />
          )}
          {problems.length > 0 && (
            <ProblemsBar
              problems={problems}
              onRetryPhotos={canRetryPhotos ? tryPhotosAgain : undefined}
              retrying={retryPhotos.isPending}
              error={photosError}
            />
          )}
          {/* 18i (4 Dec): a bento grid that shows the brand. Phones stack the tiles in the same order. */}
          <div className="grid gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
            <div className="md:col-span-2">
              <BrandHero
                brand={b}
                name={name}
                description={d.description}
                logoUrl={logoUrl}
                onEditLook={() => setEditor("look")}
                onUploadFont={(file) => void uploadTheirFont(file)}
                uploadingFont={uploadingFont}
                fontError={fontError}
                onStarterLook={() => setPicker(true)}
                confirm={
                  askToConfirm(b, "look")
                    ? {
                        onConfirm: () => void confirm(["look"], "look"),
                        busy: confirming === "look" || confirming === "all",
                      }
                    : undefined
                }
              />
            </div>
            <VoiceTile brand={b} onEdit={() => setEditor("voice")} check={checkFor("voice")} />
            <RulesTile
              rules={d.content_rules}
              onEdit={() => setEditor("rules")}
              onAdd={() => setEditor("rules-new")}
              check={checkFor("rules")}
            />
            <DnaTile
              dna={dna.data}
              brand={b}
              brandName={shortName}
              slug={client.data?.slug}
              onOpen={() => setSection("dna")}
              onWrite={() => writeDna.mutate()}
              writing={writeDna.isPending}
              error={writeDna.error}
            />
            <PillarsTile
              brand={b}
              onEdit={() => setEditor("pillars")}
              check={checkFor("pillars")}
              stats={look.data?.pillars}
              stale={lookStale}
              onUpdate={() => redoLook(["pillars"])}
              updating={makeLook.isPending}
              noPosts={!instagram}
            />
            <PhotosTile
              photos={photos}
              onOpen={() => setSection("assets")}
              problem={photosNote}
              upload={
                <UploadPhotos
                  clientId={clientId!}
                  count={0}
                  label="Upload photos"
                  variant="primary"
                />
              }
            />
            <CompetitorsTile
              state={lookState}
              brand={b}
              shortName={shortName}
              competitors={competitors.data ?? []}
              onRetry={() => redoLook()}
              seeTheirPosts={path("/instagram")}
            />
            <BrandInAction brandName={shortName} />
          </div>
        </div>
      )}

      {setUp && (
        <>
          <ResponsiveDialog
            open={askAgain}
            onClose={() => setAskAgain(false)}
            title={`Scan ${site} again?`}
            description={`Blip reads the website${readsInstagram(instagram, photoSources) ? " and Instagram" : ""} again (${scanCostLabel(readsInstagram(instagram, photoSources))}). Nothing changes until you pick what to use.`}
            primary={{
              label: "Scan again",
              onClick: () => {
                setAskAgain(false);
                scan.startAgain(owner);
              },
            }}
          >
            <PhotoChoice value={photoSources} onChange={setPhotoPick} instagram={instagram} />
          </ResponsiveDialog>
          <ModalPresence open={reviewOpen}>
            {b.pending && (
              <WhatChangedDialog
                key={waitingKey ?? ""}
                open={reviewOpen}
                onClose={() => setReviewClosedFor(waitingKey)}
                pending={b.pending}
                shortName={shortName}
                onApply={applyPicked}
                busy={applyChanges.isPending}
                error={applyError}
              />
            )}
          </ModalPresence>
          <ModalPresence open={historyOpen}>
            <BrandHistoryDrawer
              open={historyOpen}
              onClose={() => setHistoryOpen(false)}
              clientId={clientId!}
            />
          </ModalPresence>
        </>
      )}

      <ModalPresence open={picker}>
        <StarterLookPicker
          open={picker}
          onClose={() => !save.isPending && setPicker(false)}
          onUse={(look) => pickLook(look.id)}
          brandName={shortName}
          logoUrl={logoUrl}
          busy={save.isPending}
          error={pickError}
        />
      </ModalPresence>

      {/* 18i: what doesn't fit a tile (the whole Design DNA and their website; every photo and logo). */}
      {setUp && (
        <ModalPresence open={section !== null}>
          <SectionPage
            section={section}
            onClose={() => setSection(null)}
            action={
              section === "dna" ? (
                <button
                  type="button"
                  onClick={() => writeDna.mutate()}
                  disabled={writeDna.isPending}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium disabled:opacity-40"
                >
                  {writeDna.isPending ? "Writing…" : "Write again"}
                </button>
              ) : section === "assets" ? (
                <UploadPhotos clientId={clientId!} count={photos.length} variant="button" />
              ) : null
            }
          >
            {section === "assets" && (
              <AssetsBody
                clientId={clientId!}
                photos={photos}
                logoCount={logos.length}
                problem={photosNote}
              />
            )}
            {section === "dna" && (
              <div className="flex flex-col gap-6">
                <DesignDnaBody
                  dna={dna.data}
                  brand={b}
                  onWrite={() => writeDna.mutate()}
                  writing={writeDna.isPending}
                  error={writeDna.error}
                />
                {screenshot && <TheirWebsite shot={screenshot} website={d.website} />}
              </div>
            )}
          </SectionPage>
        </ModalPresence>
      )}

      <ModalPresence open={editor === "look"}>
        <EditLookDrawer
          open={editor === "look"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
          logos={logos}
        />
      </ModalPresence>
      <ModalPresence open={editor === "voice"}>
        <EditVoiceDrawer
          open={editor === "voice"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
        />
      </ModalPresence>
      <ModalPresence open={editor === "pillars"}>
        <EditPillarsDrawer
          open={editor === "pillars"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
        />
      </ModalPresence>
      <ModalPresence open={editor === "rules" || editor === "rules-new"}>
        <EditRulesDrawer
          open={editor === "rules" || editor === "rules-new"}
          onClose={() => setEditor(null)}
          client={d}
          startWithNew={editor === "rules-new"}
        />
      </ModalPresence>
    </>
  );
}

const SECTION_TITLES: Record<Exclude<Section, null>, string> = {
  assets: "Photos & assets",
  dna: "Design DNA",
};

function SectionPage({
  section,
  onClose,
  action,
  children,
}: {
  section: Section;
  onClose: () => void;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <Drawer
      open={section !== null}
      onClose={onClose}
      title={section ? SECTION_TITLES[section] : "Brand"}
      backLabel="Brand"
      footer={action}
    >
      {children}
    </Drawer>
  );
}
