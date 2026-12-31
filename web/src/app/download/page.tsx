import { DownloadView } from "../../components/download/DownloadView";
import { publicMetadata } from "../../lib/seo";

export const metadata = publicMetadata({
  title: "Download the desktop app",
  description: "Resonate in its own window on Windows, Mac and Linux, with a mini player that stays on top.",
  path: "/download",
});

export default function DownloadPage() {
  return <DownloadView />;
}
