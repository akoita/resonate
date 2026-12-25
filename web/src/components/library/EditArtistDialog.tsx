"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { DialogShell } from "./LocalFileDialogs";
import { usePersonalUploads } from "./OwnMusic";
import { useAuth } from "../auth/AuthProvider";
import type { LocalTrack } from "../../lib/localLibrary";
import "../../styles/own-music.css";
import { removeArtistPicture, renameArtistPicture, renameLocalArtist, setArtistPicture } from "../../lib/libraryArtists";

/**
 * Edit an artist of the listener's own files: the name their tracks carry and
 * a picture only they see. See lib/libraryArtists.
 */
export function EditArtistDialog({
    name,
    tracks,
    picture,
    onClose,
    onSaved,
}: {
    /** The name as it is now; "Unknown Artist" for files without one. */
    name: string;
    tracks: LocalTrack[];
    /** The picture chosen earlier, if any. */
    picture: string | null;
    onClose: () => void;
    onSaved: (name: string) => void;
}) {
    const t = useTranslations("EditArtist");
    const tCommon = useTranslations("Common");
    const { token } = useAuth();
    const { enabled: picturesAvailable } = usePersonalUploads();
    const unnamed = name === "Unknown Artist";
    const [value, setValue] = useState(unnamed ? "" : name);
    const [image, setImage] = useState<File | null>(null);
    const [dropPicture, setDropPicture] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const ids = useId().replace(/:/g, "");
    const inputRef = useRef<HTMLInputElement>(null);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !token) return;
        const next = value.trim();
        if (!next && !unnamed) {
            setError(t("nameNeeded"));
            return;
        }
        setBusy(true);
        setError(null);
        const finalName = next || name;
        try {
            if (finalName !== name) await renameLocalArtist(tracks, name, finalName);
        } catch {
            setError(t("notSaved"));
            setBusy(false);
            return;
        }
        try {
            // An unnamed artist has no picture to carry over or to set.
            if (finalName !== "Unknown Artist") {
                if (finalName !== name && !unnamed) await renameArtistPicture(token, name, finalName);
                if (image) await setArtistPicture(token, finalName, image);
                else if (dropPicture) await removeArtistPicture(token, finalName);
            }
        } catch {
            // The name is saved; say only that the picture was not.
            if (image || dropPicture) {
                setError(t("pictureNotSaved"));
                setBusy(false);
                if (finalName !== name) onSaved(finalName);
                return;
            }
        }
        onSaved(finalName);
        onClose();
    };

    return (
        <DialogShell
            title={t("title")}
            onClose={onClose}
            initialFocusRef={inputRef}
            footer={(
                <>
                    <button type="button" className="local-file-dialog__btn" onClick={onClose}>{tCommon("cancel")}</button>
                    <button type="submit" form={`${ids}-form`} className="local-file-dialog__btn local-file-dialog__btn--primary" disabled={busy}>
                        {busy ? t("saving") : t("save")}
                    </button>
                </>
            )}
        >
            <form id={`${ids}-form`} className="own-music-form" onSubmit={submit} noValidate>
                <label className="local-file-dialog__field">
                    <span>{t("name")}</span>
                    <input
                        ref={inputRef}
                        type="text"
                        maxLength={200}
                        value={value}
                        onChange={(event) => setValue(event.target.value)}
                    />
                </label>
                <p className="local-file-dialog__hint">{t("nameHint", { count: tracks.length })}</p>
                {picturesAvailable ? (
                    <>
                        <input
                            id={`${ids}-picture`}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="local-file-dialog__file"
                            onChange={(event) => {
                                setImage(event.target.files?.[0] ?? null);
                                setDropPicture(false);
                            }}
                        />
                        <label className="local-file-dialog__btn local-file-dialog__btn--small" htmlFor={`${ids}-picture`}>
                            {picture ? t("changePicture") : t("addPicture")}
                        </label>
                        {image ? <p className="local-file-dialog__hint" role="status">{image.name}</p> : null}
                        {picture ? (
                            <label className="own-music-form__rights">
                                <input
                                    type="checkbox"
                                    checked={dropPicture}
                                    disabled={image !== null}
                                    onChange={(event) => setDropPicture(event.target.checked)}
                                />
                                <span>{t("dropPicture")}</span>
                            </label>
                        ) : null}
                        <p className="local-file-dialog__hint">{t("pictureHint")}</p>
                    </>
                ) : null}
                {error ? <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{error}</p> : null}
            </form>
        </DialogShell>
    );
}
