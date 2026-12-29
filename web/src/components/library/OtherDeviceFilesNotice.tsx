"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useToast } from "../ui/Toast";
import {
    addFolderOnThisDevice,
    describeLinkResult,
    type OtherDeviceFolder,
} from "../../lib/otherDeviceFolders";
import { isFileSystemAccessSupported } from "../../lib/librarySettings";

/**
 * Files in the account that this device cannot reach. They are hidden by
 * default; this notice says how many there are, lets the listener show them
 * greyed out, and lists the ways to hear them here: put them online from the
 * device that has them, or add their folder on this device (the scan links
 * them by their path inside the folder and size).
 *
 * The rows themselves only carry a short "On another device" mark, so this is
 * the one place that says what to do. Keep each way on its own line.
 */
export function OtherDeviceFilesNotice({
    folders,
    showing,
    onToggleShowing,
    onLinked,
    showToggle = true,
    canPutOnline = false,
}: {
    folders: OtherDeviceFolder[];
    showing: boolean;
    onToggleShowing?: (show: boolean) => void;
    /** Called after a folder was added and scanned, to reload the library. */
    onLinked?: () => void | Promise<void>;
    showToggle?: boolean;
    /** The listener can put files online, so they play here without the folder (#3081). */
    canPutOnline?: boolean;
}) {
    const t = useTranslations("OtherDevice");
    const { addToast } = useToast();
    const [linking, setLinking] = useState(false);
    const total = folders.reduce((sum, folder) => sum + folder.count, 0);
    if (total === 0) return null;

    const canAddFolders = typeof window !== "undefined" && isFileSystemAccessSupported();
    const named = folders.filter((folder) => folder.name);

    const handleAdd = async () => {
        setLinking(true);
        try {
            const result = await addFolderOnThisDevice();
            if (result.status === "cancelled") return;
            addToast({
                type: result.linked > 0 ? "success" : "info",
                title: result.linked > 0 ? t("linked") : t("scanned", { folderName: result.folderName }),
                message: describeLinkResult(result),
            });
            await onLinked?.();
        } catch {
            addToast({ type: "error", title: t("failed"), message: t("failedBody") });
        } finally {
            setLinking(false);
        }
    };

    return (
        <div className="other-device-files" role="note" data-testid="other-device-files">
            <p className="other-device-files__text">
                <strong>
                    {t("notHere", { total })}
                </strong>{" "}
                {named.length > 0 ? (
                    <>
                        {t.rich("inFolders", {
                            count: named.length,
                            folders: () => named.map((folder, index) => (
                                <span key={folder.name}>
                                    {index > 0 ? (index === named.length - 1 ? ` ${t("and")} ` : ", ") : ""}
                                    <span className="other-device-files__folder">{t("folderName", { name: folder.name ?? "" })}</span>
                                    {named.length > 1 ? ` (${folder.count})` : ""}
                                </span>
                            )),
                        })}
                    </>
                ) : (
                    t("addedElsewhere")
                )}
            </p>
            {canPutOnline && canAddFolders ? (
                <div className="other-device-files__how">
                    <p className="other-device-files__how-title">{t("howTitle")}</p>
                    <ul className="other-device-files__ways">
                        <li>{t("wayOnline")}</li>
                        <li>{t("wayFolder")}</li>
                    </ul>
                </div>
            ) : (
                <p className="other-device-files__how">
                    {canPutOnline ? t("onlineOnly") : canAddFolders ? t("addHere") : t("useOther")}
                </p>
            )}
            <div className="other-device-files__actions">
                {canAddFolders ? (
                    <button
                        type="button"
                        className="other-device-files__add"
                        onClick={() => void handleAdd()}
                        disabled={linking}
                    >
                        {linking ? t("scanning") : named.length === 1 ? t("addNamed", { name: named[0]!.name ?? "" }) : t("addFolder")}
                    </button>
                ) : null}
                {showToggle && onToggleShowing ? (
                    <label className="library-switch">
                        <input
                            type="checkbox"
                            checked={showing}
                            onChange={(event) => onToggleShowing(event.target.checked)}
                            className="library-switch__input"
                        />
                        {t("showGreyed")}
                    </label>
                ) : null}
            </div>
        </div>
    );
}
