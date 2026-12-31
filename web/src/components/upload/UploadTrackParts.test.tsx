import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup as renderMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import en from "../../i18n/messages/en.json";

vi.mock("../../styles/stem-pricing.css", () => ({}));

import type { TrackPartsOutcome } from "../../lib/officialStems";
import { UploadDone, UploadProgress } from "./UploadProgress";
import { UploadTrackParts } from "./UploadTrackParts";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

/** With the app's provider: these components format lists in the reader's language. */
const renderToStaticMarkup = (element: ReactElement) =>
  renderMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">{element}</NextIntlClientProvider>);

const wav = (name: string) => new File(["riff"], name, { type: "audio/wav" });

describe("the artist's own parts on the Upload page", () => {
  it("is optional and closed, and says the song is separated without them", () => {
    const html = renderToStaticMarkup(<UploadTrackParts trackId="t1" parts={undefined} onChange={() => undefined} />);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("Your own parts");
    expect(html).toContain("Optional. Without them, we separate the song for you.");
    // One row per part, and a way to pick them all at once.
    for (const part of ["Vocals", "Drums", "Bass", "Guitar", "Piano", "Other"]) expect(html).toContain(`>${part}<`);
    expect(html).toContain("Choose several files");
    expect(html).toContain('multiple=""');
  });

  it("names the chosen parts on the closed line", () => {
    const html = renderToStaticMarkup(
      <UploadTrackParts trackId="t1" parts={{ vocals: wav("v.wav"), bass: wav("b.wav") }} onChange={() => undefined} />,
    );
    expect(html).toContain("Vocals and Bass: sent with the song, then checked against it.");
    expect(html).toContain("v.wav");
  });

  it("adds a step for them while publishing, only when there are some", () => {
    const stage = { step: "parts", track: 1, total: 3, title: "Night Drive" } as const;
    const withParts = renderToStaticMarkup(<UploadProgress title="Tides" stage={stage} totalBytes={10} deposit={false} parts />);
    expect(withParts).toContain("Send and check your own parts");
    expect(withParts).toContain("Track 2 of 3: Night Drive");
    expect(withParts).toContain("Your release is in.");
    const without = renderToStaticMarkup(<UploadProgress title="Tides" stage={{ step: "send", sent: 0.5 }} totalBytes={10} deposit={false} />);
    expect(without).not.toContain("your own parts");
  });

  it("says afterwards what was added and why a part was refused, without calling the release failed", () => {
    const parts: TrackPartsOutcome[] = [
      { trackTitle: "One", added: ["vocals", "bass"], waiting: false, issues: [], failed: false },
      { trackTitle: "Two", added: [], waiting: false, issues: [{ stemType: "drums", message: "The drums (d.wav) file is silent." }], failed: false },
      { trackTitle: "Three", added: [], waiting: false, issues: [], failed: true },
    ];
    const html = renderToStaticMarkup(<UploadDone title="Tides" releaseId="r1" cover={null} parts={parts} onAnother={() => undefined} />);
    expect(html).toContain("We have Tides");
    expect(html).toContain("Your own parts are in");
    expect(html).toContain("One: Vocals and Bass");
    expect(html).toContain("Some of your own parts were not added");
    expect(html).toContain("The drums (d.wav) file is silent.");
    expect(html).toContain("The parts of Three could not be sent.");
    expect(html).toContain("Your release is published all the same");

    expect(html).toContain("They show as Official on the release.");
    const waiting = renderToStaticMarkup(
      <UploadDone title="Tides" releaseId="r1" cover={null} parts={[{ ...parts[0], waiting: true }]} onAnother={() => undefined} />,
    );
    expect(waiting).toContain("once your song has passed its audio check");

    const plain = renderToStaticMarkup(<UploadDone title="Tides" releaseId="r1" cover={null} onAnother={() => undefined} />);
    expect(plain).not.toContain("own parts");
  });
});
