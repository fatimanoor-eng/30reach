import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PageHeader } from "../../app/PageHeader";
import { Card } from "../../components/Card";
import { Drawer } from "../../components/Drawer";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { formatShortDate, plural } from "../../lib/format";
import { useClient } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useClientDetails, useLogoUrl, usePlatformRows } from "../clients/clients-api";
import { useAssetUrls, useBrand, useBrandAssets, useSaveBrand } from "./brand-api";
import { type Brand, isSetUp, pillarsSummary, voiceSummary } from "./brand-rules";
import { EditPillarsDrawer, EditRulesDrawer, EditVoiceDrawer } from "./BrandEditors";
import { BrandHero } from "./BrandHero";
import { BrandInAction } from "./BrandInAction";
import { AssetsBody, PillarsBody, RulesBody, UploadPhotos, VoiceBody } from "./BrandSections";
import { BrandSetup } from "./BrandSetup";
import { EditLookDrawer } from "./EditLookDrawer";
import { starterLook } from "./starter-looks";
import { StarterLookPicker } from "./StarterLookPicker";

type Editor = "look" | "voice" | "pillars" | "rules" | "rules-new" | null;
type Section = "pillars" | "voice" | "assets" | "rules" | null;

/**
 * Brand (B1; Figma 18a, 18c, 18e, 18f, M26). Not set up → two ways in (18a); the scan comes in B2, so
 * for now that's a starter look (18f). Set up → the brand page: hero in the client's colours and fonts,
 * Content pillars, Voice, Photos & assets, Rules, and "Brand in action" beside them (sticky). Everything
 * has Edit. Phones (M26): the hero, then tappable rows that open full-screen section pages.
 * "Next to competitors" (B4), Scan again (B2/B3) and Make a post (Studio) arrive with their slices.
 */
export function BrandPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const details = useClientDetails(clientId);
  const platforms = usePlatformRows(clientId);
  const brand = useBrand(clientId);
  const assets = useBrandAssets(clientId);
  const save = useSaveBrand(clientId);
  const toast = useToast();
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [picker, setPicker] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [section, setSection] = useState<Section>(null);

  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo");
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
  const setUp = isSetUp(b);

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
            ? sourceLine(b)
            : "Studio and Blip use the brand for every post. Pick how to start; you can change it any time."
        }
      />

      {!setUp ? (
        <BrandSetup
          name={shortName}
          website={d.website}
          instagram={instagram}
          brandName={shortName}
          logoUrl={logoUrl}
          onSeeLooks={() => setPicker(true)}
        />
      ) : (
        <div className="flex flex-col gap-4 md:gap-6">
          <BrandHero
            brand={b}
            name={name}
            description={d.description}
            logoUrl={logoUrl}
            onEditLook={() => setEditor("look")}
          />

          {tabletUp ? (
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:gap-6">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <Card
                  title="Content pillars"
                  action={<EditLink onClick={() => setEditor("pillars")} />}
                >
                  <Lead>What they talk about. Studio suggests posts for each.</Lead>
                  <PillarsBody brand={b} onEdit={() => setEditor("pillars")} />
                </Card>
                <Card title="Voice" action={<EditLink onClick={() => setEditor("voice")} />}>
                  <Lead>
                    {b.source === "scan"
                      ? "Written by Blip from their site and posts."
                      : "How they sound. Blip writes posts in this voice."}
                  </Lead>
                  <VoiceBody brand={b} onEdit={() => setEditor("voice")} />
                </Card>
                <Card
                  title="Photos & assets"
                  action={<UploadPhotos clientId={clientId!} count={photos.length} />}
                >
                  <Lead>Their own images. Studio uses these first.</Lead>
                  <AssetsBody clientId={clientId!} photos={photos} logoCount={logos.length} />
                </Card>
                <Card
                  title="Rules"
                  action={
                    <button
                      type="button"
                      onClick={() => setEditor("rules-new")}
                      className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
                    >
                      Add rule
                    </button>
                  }
                >
                  <Lead>Posts never say these. Health checks use them too.</Lead>
                  <RulesBody
                    rules={d.content_rules}
                    website={d.website}
                    onAdd={() => setEditor("rules-new")}
                  />
                </Card>
              </div>
              <aside
                aria-label="Brand in action"
                className="xl:sticky xl:top-6 xl:w-90 xl:shrink-0"
              >
                <BrandInAction brand={b} brandName={shortName} logoUrl={logoUrl} />
              </aside>
            </div>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                <SectionRow
                  title="Content pillars"
                  text={pillarsSummary(b.pillars)}
                  onOpen={() => setSection("pillars")}
                />
                <SectionRow
                  title="Voice"
                  text={voiceSummary(b.voice)}
                  onOpen={() => setSection("voice")}
                />
                <SectionRow
                  title="Photos & assets"
                  text={`${plural(photos.length, "photo")} · ${plural(logos.length, "logo")}`}
                  onOpen={() => setSection("assets")}
                />
                <SectionRow
                  title="Rules"
                  text={
                    d.content_rules.length ? plural(d.content_rules.length, "rule") : "None yet"
                  }
                  onOpen={() => setSection("rules")}
                />
              </ul>
              <BrandInAction brand={b} brandName={shortName} logoUrl={logoUrl} compact />
            </>
          )}
        </div>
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

      {/* Phone section pages (M26): the same content as the desktop cards, full screen. */}
      {setUp && (
        <ModalPresence open={section !== null}>
          <SectionPage
            section={section}
            onClose={() => setSection(null)}
            action={
              section === "assets" ? (
                <UploadPhotos clientId={clientId!} count={photos.length} variant="button" />
              ) : section ? (
                <button
                  type="button"
                  onClick={() => setEditor(section === "rules" ? "rules-new" : section)}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-ink px-4 text-body-sm font-medium text-white"
                >
                  {section === "rules" ? "Add rule" : "Edit"}
                </button>
              ) : null
            }
          >
            {section === "pillars" && <PillarsBody brand={b} onEdit={() => setEditor("pillars")} />}
            {section === "voice" && <VoiceBody brand={b} onEdit={() => setEditor("voice")} />}
            {section === "assets" && (
              <AssetsBody clientId={clientId!} photos={photos} logoCount={logos.length} />
            )}
            {section === "rules" && (
              <RulesBody
                rules={d.content_rules}
                website={d.website}
                onAdd={() => setEditor("rules-new")}
              />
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

/** Header line under "Brand": where the brand came from. */
function sourceLine(b: Brand): string {
  const edit = "Edit anything; Blip and Studio use it.";
  const look = starterLook(b.starter_look);
  if (b.source === "starter" && look) return `Starter look: ${look.name}. ${edit}`;
  if (b.source === "scan")
    return `Found on their website, ${formatShortDate(b.updated_at)}. ${edit}`;
  return `Set up by the team. ${edit}`;
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="-mt-3 mb-4 text-small text-muted">{children}</p>;
}

function EditLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
    >
      Edit
    </button>
  );
}

function SectionRow({ title, text, onOpen }: { title: string; text: string; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-18 w-full items-center gap-3 rounded-card border border-line bg-surface px-5 py-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-card">{title}</span>
          <span className="block truncate text-small text-muted">{text}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" className="text-muted" />
      </button>
    </li>
  );
}

const SECTION_TITLES: Record<Exclude<Section, null>, string> = {
  pillars: "Content pillars",
  voice: "Voice",
  assets: "Photos & assets",
  rules: "Rules",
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
