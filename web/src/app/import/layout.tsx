import { privatePageMetadata } from "../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("import");

export default function RouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
