import type { Metadata } from "next";
import { DropsBrowseExplorer } from "../../components/drops/DropsBrowseExplorer";
import {
  dropsBrowseRequest,
  parseDropsBrowseQuery,
  type DropsSearchParams,
} from "../../components/drops/DropsBrowseView";
import { fetchDropsBrowse } from "../../lib/api";

export const metadata: Metadata = {
  title: "Drops",
  description: "Browse scarce, non-commercial music moments from Resonate artists.",
};

export default async function DropsPage({
  searchParams,
}: {
  searchParams?: Promise<DropsSearchParams>;
}) {
  const query = parseDropsBrowseQuery(await searchParams);
  let result;
  try {
    result = await fetchDropsBrowse(dropsBrowseRequest(query));
  } catch {
    return <DropsBrowseExplorer query={query} initialFailed />;
  }
  return <DropsBrowseExplorer initialResult={result} query={query} />;
}
