import type { Metadata } from "next";
import { Suspense } from "react";
import AssistantConsent from "../../../components/assistants/AssistantConsent";

export const metadata: Metadata = {
  title: "Connect an assistant · Resonate",
  robots: { index: false, follow: false },
};

/** Consent step of assistant sign-in (#2807): an outside assistant asks to act for the listener. */
export default function ConnectAssistantPage() {
  return (
    <Suspense fallback={null}>
      <AssistantConsent />
    </Suspense>
  );
}
