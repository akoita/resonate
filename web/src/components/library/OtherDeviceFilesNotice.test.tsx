/**
 * Local files across devices: the note that says which of your files are not
 * on this device, where they are, and how to make them play here.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock("../../lib/otherDeviceFolders", () => ({ addFolderOnThisDevice: vi.fn(), describeLinkResult: vi.fn() }));
const browser = vi.hoisted(() => ({ canAddFolders: false }));
vi.mock("../../lib/librarySettings", () => ({ isFileSystemAccessSupported: () => browser.canAddFolders }));

import { OtherDeviceFilesNotice } from "./OtherDeviceFilesNotice";

describe("OtherDeviceFilesNotice", () => {
    it("names the folder the hidden files are in and offers to show them", () => {
        const html = renderToStaticMarkup(
            <OtherDeviceFilesNotice folders={[{ name: "Caravelle", count: 18 }]} showing={false} onToggleShowing={() => undefined} />,
        );
        expect(html).toContain("18 of your files are not on this device.");
        expect(html).toContain("“Caravelle”");
        expect(html).toContain("Show them greyed out");
    });

    it("lists several folders with their counts", () => {
        const html = renderToStaticMarkup(
            <OtherDeviceFilesNotice folders={[{ name: "Caravelle", count: 2 }, { name: "Demos", count: 1 }, { name: null, count: 4 }]} showing />,
        );
        expect(html).toContain("7 of your files are not on this device.");
        expect(html).toContain("“Caravelle”</span> (2)");
        expect(html).toContain(" and <span");
    });

    it("says how to hear them here where files can be put online", () => {
        const html = renderToStaticMarkup(
            <OtherDeviceFilesNotice folders={[{ name: null, count: 4 }]} showing canPutOnline />,
        );
        expect(html).toContain("open your Library on the device that has them and choose “Play on all my devices”");
        expect(html).not.toContain("Open Resonate in Chrome");
    });

    it("tells a browser that cannot add folders, with nothing to put online, where to go", () => {
        const html = renderToStaticMarkup(<OtherDeviceFilesNotice folders={[{ name: null, count: 4 }]} showing />);
        expect(html).toContain("Open Resonate in Chrome");
    });

    it("lists both ways, one per line, where the listener can do either", () => {
        vi.stubGlobal("window", {});
        browser.canAddFolders = true;
        try {
            const html = renderToStaticMarkup(
                <OtherDeviceFilesNotice folders={[{ name: "Caravelle", count: 18 }]} showing canPutOnline />,
            );
            expect(html).toContain("To hear them here, do one of these:");
            expect(html).toContain("<li>On the device that has them, open your Library and choose “Play on all my devices”");
            expect(html).toContain("<li>If their folder is on this device too, add it here.</li>");
            expect(html).toContain("Add “Caravelle” here");
        } finally {
            browser.canAddFolders = false;
            vi.unstubAllGlobals();
        }
    });

    it("renders nothing when every file plays here", () => {
        expect(renderToStaticMarkup(<OtherDeviceFilesNotice folders={[]} showing={false} />)).toBe("");
    });
});
