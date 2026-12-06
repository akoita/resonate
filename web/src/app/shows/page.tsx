import { ShowsExplorer } from "../../components/shows/ShowsExplorer";
import { listCampaigns, type CampaignListOptions, type CampaignListStatus } from "../../lib/shows";

type SearchParams = Record<string, string | string[] | undefined>;

const OPERATOR_FILTER_STATUSES = new Set<CampaignListStatus>([
  "active",
  "funded",
  "cancelled",
  "refund_available",
  "released",
]);

function firstParam(params: SearchParams | undefined, key: string): string | undefined {
  const value = params?.[key];
  return Array.isArray(value) ? value[0] : value;
}

function campaignListOptions(params: SearchParams | undefined): {
  activeFilter: "default" | "all" | CampaignListStatus;
  options: CampaignListOptions;
} {
  const status = firstParam(params, "status");
  if (status && OPERATOR_FILTER_STATUSES.has(status as CampaignListStatus)) {
    return {
      activeFilter: status as CampaignListStatus,
      options: { status: status as CampaignListStatus },
    };
  }
  if (firstParam(params, "scope") === "all") {
    return { activeFilter: "all", options: { scope: "all" } };
  }
  return { activeFilter: "default", options: {} };
}

export default async function ShowsExplorerPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}) {
  const resolvedSearchParams = await searchParams;
  const { activeFilter, options } = campaignListOptions(resolvedSearchParams);
  const campaigns = await listCampaigns(options);

  return (
    <ShowsExplorer
      initialCampaigns={campaigns}
      activeFilter={activeFilter}
      options={options}
    />
  );
}
