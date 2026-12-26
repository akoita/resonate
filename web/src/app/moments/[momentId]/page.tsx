import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  editionsRemaining,
  fetchPublicCollectible,
  fetchPublicMoment,
  momentShareDescription,
  momentShareTitle,
  type PublicCollectibleShare,
  type PublicMomentShare,
} from "../../../lib/momentShare";
import { MomentPermalinkCard } from "../../../components/punchline/MomentPermalinkCard";
import { MomentShareButton } from "../../../components/punchline/MomentShareButton";
import { dropShareMessage, type DropShareInput } from "../../../lib/collectibleShare";
import { formatPriceCents, rightsLabelText } from "../../../components/punchline/punchlineDropHelpers";
import { resolveClipUrl } from "../../../components/punchline/punchlineCollectHelpers";
import {
  canonicalPath,
  decodePathSegment,
  publicMetadata,
} from "../../../lib/seo";

/**
 * Public moment permalink (#1477 slice 2). Server-rendered so social crawlers
 * get rich metadata + an OG card (see `opengraph-image.tsx`). `?c=<collectibleId>`
 * upgrades the page to the edition-pride view when the collector opted in;
 * otherwise it silently falls back to the plain moment view.
 */

interface Props {
  params: Promise<{ momentId: string }>;
  searchParams: Promise<{ c?: string }>;
}

type LoadedShare = {
  share: PublicMomentShare | null;
  edition: PublicCollectibleShare["edition"] | null;
};

async function loadShare(momentId: string, collectibleId?: string): Promise<LoadedShare> {
  if (collectibleId) {
    const collectible = await fetchPublicCollectible(collectibleId);
    // Guard against a mismatched `?c` (collectible of a different moment).
    if (collectible && collectible.moment.id === momentId) {
      return { share: collectible, edition: collectible.edition };
    }
  }
  const share = await fetchPublicMoment(momentId);
  return { share, edition: null };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { momentId } = await params;
  const { c } = await searchParams;
  const decodedMomentId = decodePathSegment(momentId);
  const path = canonicalPath("moments", decodedMomentId);
  try {
    const { share, edition } = await loadShare(decodedMomentId, c);
    if (!share) {
      return publicMetadata({
        title: "Moment",
        description: "Discover collectible music moments on Resonate.",
        path,
      });
    }
    const title = momentShareTitle(share);
    const description = momentShareDescription(share, edition);
    // Keep the file-based OG card as the social image while the helper supplies
    // the shared fallback/canonical/robots behavior.
    return publicMetadata({
      title,
      description,
      openGraphType: "article",
      image: canonicalPath("moments", decodedMomentId, "opengraph-image"),
      path,
    });
  } catch {
    return publicMetadata({
      title: "Moment",
      description: "Discover collectible music moments on Resonate.",
      path,
    });
  }
}

export default async function MomentPermalinkPage({ params, searchParams }: Props) {
  const t = await getTranslations("Drops");
  const { momentId } = await params;
  const { c } = await searchParams;
  const decodedMomentId = decodePathSegment(momentId);
  const { share, edition } = await loadShare(decodedMomentId, c);
  if (!share) {
    notFound();
  }

  const left = editionsRemaining(share.moment);
  const clipUrl = resolveClipUrl(share.moment.clipAssetUri);
  const footer = [share.artistName, share.track.title].filter(Boolean).join(" · ");
  // Visitor share (#1917): invites people to collect this moment, with the
  // price or "free" stated honestly. Never the collector's edition details.
  const shareInput: DropShareInput = {
    dropTitle: share.drop.title,
    trackTitle: share.track.title,
    artistName: share.artistName,
    lyricText: share.moment.lyricText,
    moments: [share.moment],
  };
  const nativeShare = dropShareMessage(shareInput, "native");

  return (
    <main
      style={{
        maxWidth: 560,
        margin: "0 auto",
        padding: "32px 20px 64px",
        display: "flex",
        flexDirection: "column",
        gap: 24,
      }}
    >
      <span className="punchline-collect-eyebrow">{t("permalink.eyebrow")}</span>

      <MomentPermalinkCard share={share} clipUrl={clipUrl} />

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {edition ? (
          <p style={{ fontWeight: 700, margin: 0 }}>
            {t("permalink.collectedBy", { editionNumber: edition.editionNumber, editionSize: share.moment.editionSize, collectorDisplayName: edition.collectorDisplayName })}
          </p>
        ) : null}
        {footer ? <p style={{ opacity: 0.85, margin: 0 }}>{footer}</p> : null}
        <p style={{ opacity: 0.85, margin: 0 }}>
          {left > 0
            ? t("permalink.left", { left, editionSize: share.moment.editionSize })
            : t("soldOut")}{" "}
          · {formatPriceCents(share.moment.priceCents)}
        </p>
        <p style={{ opacity: 0.7, fontSize: 13, margin: 0 }}>{rightsLabelText(share.moment.rightsLabel, t)}</p>
        <Link
          href={`/release/${encodeURIComponent(share.release.id)}?focus=moments`}
          className="punchline-btn-primary"
          style={{ marginTop: 8, textAlign: "center" }}
        >
          {t("permalink.collect")}
        </Link>
        <div className="punchline-collect-actions" style={{ justifyContent: "center" }}>
          <MomentShareButton
            momentId={share.moment.id}
            dropId={share.drop.id}
            context="permalink"
            trigger="drop_page"
            shareTitle={nativeShare.title}
            shareText={nativeShare.text}
            xText={dropShareMessage(shareInput, "x").text}
            label={t("permalink.share")}
          />
        </div>
      </section>
    </main>
  );
}
