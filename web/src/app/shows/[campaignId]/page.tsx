import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CampaignDetailView } from "../../../components/shows/CampaignDetailView";
import { CampaignViewerLookup } from "../../../components/shows/CampaignViewerLookup";
import {
  campaignDisplayTitle,
  canonicalCampaignRedirect,
  getCampaign,
} from "../../../lib/shows";
import {
  canonicalPath,
  decodePathSegment,
  publicMetadata,
  safeText,
} from "../../../lib/seo";

interface Props {
  params: Promise<{ campaignId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { campaignId } = await params;
  const decodedCampaignId = decodePathSegment(campaignId);
  try {
    const campaign = await getCampaign(decodedCampaignId);
    if (!campaign) {
      // Not public: either unknown or a restricted artist's campaign (#2836).
      return {
        ...publicMetadata({
          title: "Show campaign",
          description: "Discover fan-funded artist booking campaigns on Resonate.",
          path: canonicalPath("shows", decodedCampaignId),
        }),
        robots: { index: false, follow: false },
      };
    }

    const title = campaignDisplayTitle(campaign);
    const description = safeText(
      campaign.tagline,
      `${campaign.artistName} in ${campaign.city}. Discover this fan-funded show campaign on Resonate.`,
      200,
    );
    const image = campaign.cardImage || campaign.heroImage || campaign.visuals[0]?.url;
    return publicMetadata({
      title,
      description,
      image,
      imageAlt: title,
      path: canonicalPath("shows", campaign.id),
    });
  } catch {
    return publicMetadata({
      title: "Show campaign",
      description: "Discover fan-funded artist booking campaigns on Resonate.",
      path: canonicalPath("shows", decodedCampaignId),
    });
  }
}

export default async function CampaignDetailPage({ params }: Props) {
  const { campaignId } = await params;
  const requestedId = decodePathSegment(campaignId);
  const campaign = await getCampaign(requestedId);
  if (!campaign) {
    // #2836: the server reads without a session; a restricted artist's
    // campaign is looked up again in the browser for viewers allowed to see it.
    return <CampaignViewerLookup requestedId={requestedId} view="detail" />;
  }
  // #2130: a campaign reached by its internal id lands on its slug URL.
  const canonicalRedirect = canonicalCampaignRedirect(requestedId, campaign);
  if (canonicalRedirect) {
    redirect(canonicalRedirect);
  }

  return <CampaignDetailView campaign={campaign} requestedId={requestedId} />;
}
