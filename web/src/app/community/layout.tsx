import { privatePageMetadata } from "../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("community");

export default function CommunityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
