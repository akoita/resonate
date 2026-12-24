import { privatePageMetadata } from "../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("player");

export default function RouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
