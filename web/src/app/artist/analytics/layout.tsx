import { privatePageMetadata } from "../../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("analytics");

export default function RouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
