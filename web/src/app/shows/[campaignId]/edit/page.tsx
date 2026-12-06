import { redirect } from "next/navigation";
import { CampaignEditView } from "../../../../components/shows/CampaignEditView";
import { CampaignViewerLookup } from "../../../../components/shows/CampaignViewerLookup";
import { canonicalCampaignRedirect, getCampaign } from "../../../../lib/shows";
import { decodePathSegment } from "../../../../lib/seo";

interface Props {
  params: Promise<{ campaignId: string }>;
}

export default async function EditShowCampaignPage({ params }: Props) {
  const { campaignId } = await params;
  const requestedId = decodePathSegment(campaignId);
  const campaign = await getCampaign(requestedId);
  if (!campaign) {
    // #2836: the server reads without a session; a restricted artist's
    // campaign is looked up again in the browser for viewers allowed to see it.
    return <CampaignViewerLookup requestedId={requestedId} view="edit" />;
  }
  // #2130: a draft reached by its internal id lands on its slug edit URL.
  const canonicalRedirect = canonicalCampaignRedirect(requestedId, campaign, "/edit");
  if (canonicalRedirect) {
    redirect(canonicalRedirect);
  }
  return <CampaignEditView campaign={campaign} />;
}
