import { privatePageMetadata } from "../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("wallet");

export default function RouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
