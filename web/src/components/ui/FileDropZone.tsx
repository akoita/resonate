"use client";

import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { audioFileProblem } from "../../lib/releaseUpload";

/** Phones and some browsers do not know every audio type by name, so extensions are listed too. */
const AUDIO_ACCEPT = "audio/*,.mp3,.wav,.flac,.aif,.aiff,.m4a,.ogg";
const isAudio = (file: File) => audioFileProblem(file) !== "unsupported";

type FileDropZoneProps = {
    onFileSelect: (file: File) => void;
    onFilesSelect?: (files: File[]) => void;
    accept?: string;
    disabled?: boolean;
    multiple?: boolean;
    directory?: boolean;
    /** Optional accessible name for the drop target and file picker. */
    ariaLabel?: string;
    /** Chosen files that are not audio, so the page can say so. */
    onRejected?: (files: File[]) => void;
    /** Replaces the built-in invitation and list of formats. */
    title?: ReactNode;
    hint?: ReactNode;
    className?: string;
};

export function FileDropZone({
    onFileSelect,
    onFilesSelect,
    accept = AUDIO_ACCEPT,
    disabled = false,
    multiple = false,
    directory = false,
    ariaLabel,
    onRejected,
    title,
    hint,
    className,
}: FileDropZoneProps) {
    const t = useTranslations("FileDropZone");
    const [isDragging, setIsDragging] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const descriptionId = `file-drop-zone-description-${useId().replace(/:/g, "")}`;
    const accessibleName = ariaLabel ?? (
        directory
            ? t("selectFolder")
            : multiple
                ? t("selectFiles")
                : t("selectFile")
    );

    const handleDragOver = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (!disabled) {
                setIsDragging(true);
            }
        },
        [disabled]
    );

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    }, []);

    const traverseFileTree = useCallback(async (entry: FileSystemEntry): Promise<File[]> => {
        const results: File[] = [];

        async function recursiveTraverse(item: FileSystemEntry) {
            if (item.isFile) {
                const fileEntry = item as FileSystemFileEntry;
                return new Promise<void>((resolve) => {
                    fileEntry.file((file: File) => {
                        // A folder holds covers and notes too: take only its audio.
                        if (item === entry || isAudio(file)) results.push(file);
                        resolve();
                    });
                });
            } else if (item.isDirectory) {
                const dirEntry = item as FileSystemDirectoryEntry;
                const dirReader = dirEntry.createReader();
                const entries = await new Promise<FileSystemEntry[]>((resolve) => dirReader.readEntries(resolve));
                for (const entryItem of entries) {
                    await recursiveTraverse(entryItem);
                }
            }
        }

        await recursiveTraverse(entry);
        return results;
    }, []);

    const deliver = useCallback((files: File[]) => {
        const audio = files.filter(isAudio);
        const others = files.filter((file) => !isAudio(file));
        if (others.length > 0) onRejected?.(others);
        if (audio.length === 0) return;
        if (multiple && onFilesSelect) onFilesSelect(audio);
        else onFileSelect(audio[0]);
    }, [multiple, onFileSelect, onFilesSelect, onRejected]);

    const handleDrop = useCallback(
        async (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);

            if (disabled) return;

            const items = e.dataTransfer.items;
            if (items && items.length > 0) {
                const entryPromises = Array.from(items).map(item => {
                    const entry = item.webkitGetAsEntry();
                    if (entry) {
                        return traverseFileTree(entry);
                    }
                    return Promise.resolve([]);
                });

                const fileArrays = await Promise.all(entryPromises);
                deliver(fileArrays.flat());
            } else {
                // Fallback for browsers that don't support items
                deliver(Array.from(e.dataTransfer.files));
            }
        },
        [deliver, disabled, traverseFileTree]
    );

    const handleClick = useCallback(() => {
        if (!disabled && inputRef.current) {
            inputRef.current.click();
        }
    }, [disabled]);

    const handleInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            deliver(Array.from(e.target.files ?? []));
            // Reset input so the same file can be selected again
            e.target.value = "";
        },
        [deliver]
    );

    return (
        <div
            className={`file-drop-zone ${isDragging ? "file-drop-zone-active" : ""} ${disabled ? "file-drop-zone-disabled" : ""} ${className ?? ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={handleClick}
            role="button"
            aria-label={accessibleName}
            aria-describedby={descriptionId}
            aria-disabled={disabled}
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleClick();
                }
            }}
        >
            <input
                ref={inputRef}
                type="file"
                accept={accept}
                onChange={handleInputChange}
                style={{ display: "none" }}
                disabled={disabled}
                multiple={multiple}
                {...(directory ? { webkitdirectory: "" } : {})}
            />
            <div className="file-drop-zone-icon">
                <svg
                    aria-hidden="true"
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
            </div>
            <span className="file-drop-zone-primary">
                {title ?? (multiple
                    ? <>{t("dropFiles")}{" "}<span className="file-drop-zone-link">{t("browse")}</span></>
                    : <>{t("dropFile")}{" "}<span className="file-drop-zone-link">{t("browse")}</span></>)
                }
            </span>
            <span id={descriptionId} className="file-drop-zone-secondary">
                {hint ?? (directory ? t("folderHint") : t("formats"))}
            </span>
        </div>
    );
}
