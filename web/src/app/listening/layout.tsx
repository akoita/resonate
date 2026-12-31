import { privatePageMetadata } from "../../i18n/pageMetadata";

export const generateMetadata = privatePageMetadata("yourListening");

export default function ListeningLayout({ children }: { children: React.ReactNode }) {
  return children;
}
