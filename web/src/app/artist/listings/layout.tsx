import { privatePageMetadata } from "../../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("listings");

export default function ArtistListingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
