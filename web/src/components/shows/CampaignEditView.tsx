import Link from "next/link";
import { CampaignDraftEditGate } from "./CampaignDraftEditGate";
import { CampaignDraftForm } from "./CampaignDraftForm";
import { campaignDisplayTitle, campaignHref, type Campaign } from "../../lib/shows";

/** The draft edit page body, shared by the server route and the signed-in lookup (#2836). */
export function CampaignEditView({ campaign }: { campaign: Campaign }) {
  const displayTitle = campaignDisplayTitle(campaign);

  return (
    <main className="shows-surface shows-page">
      <div className="shows-create">
        <nav className="show-detail__breadcrumb" aria-label="Breadcrumb">
          <Link href="/shows">Shows</Link>
          <span aria-hidden>/</span>
          <Link href={campaignHref(campaign)}>{displayTitle}</Link>
          <span aria-hidden>/</span>
          <span>Edit</span>
        </nav>

        <header className="shows-create__header">
          <span className="shows-home-section__kicker">Campaign desk</span>
          <h1>Edit draft campaign</h1>
          <p>
            Terms and pledge tiers can change until the campaign is approved.
            After that, the funding terms are fixed so backers know what they
            signed up for.
          </p>
        </header>

        {campaign.rawStatus === "draft" ? (
          <CampaignDraftEditGate campaign={campaign}>
            <CampaignDraftForm campaign={campaign} />
          </CampaignDraftEditGate>
        ) : (
          <section className="shows-create__panel">
            <h2>Campaign is active</h2>
            <p>Only draft campaigns can be edited from this screen.</p>
            <Link href={campaignHref(campaign)}>Back to campaign</Link>
          </section>
        )}
      </div>
    </main>
  );
}
