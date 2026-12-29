/**
 * What the listener looks at before their own files give way to the artists'
 * releases (#3180): matches grouped by release, the ones a person would not
 * doubt already ticked, the doubtful ones apart and never ticked for them.
 */
import type { CatalogMatch, CatalogSwap } from "../shared/api/types";

export type ReviewGroup = {
    releaseId: string;
    releaseTitle: string;
    artist: string;
    artworkPath: string | null;
    /** In the release's order. */
    matches: CatalogMatch[];
};

export type Review = {
    /** Matches a person would not doubt (`sure`, `likely`), by release, largest first. */
    groups: ReviewGroup[];
    /** Matches only the listener can settle (`check`). */
    doubts: CatalogMatch[];
};

/** One line of the review: a file and the release offered for it. */
export function matchKey(match: Pick<CatalogMatch, "trackId">): string {
    return match.trackId;
}

/** Each of the listener's files once: the server gives one release per file, a repeat is dropped. */
export function reviewOf(matches: readonly CatalogMatch[]): Review {
    const seen = new Set<string>();
    const groups = new Map<string, ReviewGroup>();
    const doubts: CatalogMatch[] = [];
    for (const match of matches) {
        if (seen.has(matchKey(match))) continue;
        seen.add(matchKey(match));
        if (match.confidence === "check") {
            doubts.push(match);
            continue;
        }
        const group = groups.get(match.releaseId);
        if (group) group.matches.push(match);
        else {
            groups.set(match.releaseId, {
                releaseId: match.releaseId,
                releaseTitle: match.releaseTitle,
                artist: match.artist,
                artworkPath: match.artworkPath,
                matches: [match],
            });
        }
    }
    const ordered = [...groups.values()];
    for (const group of ordered) {
        group.matches.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.title.localeCompare(b.title));
    }
    ordered.sort((a, b) => b.matches.length - a.matches.length || a.releaseTitle.localeCompare(b.releaseTitle));
    doubts.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
    return { groups: ordered, doubts };
}

/** Ticked when the dialog opens: everything but the doubts. */
export function initialSelection(review: Review): Set<string> {
    return new Set(review.groups.flatMap((group) => group.matches.map(matchKey)));
}

export type Ticked = "all" | "some" | "none";

export function tickedOf(matches: readonly CatalogMatch[], selected: ReadonlySet<string>): Ticked {
    const count = matches.filter((match) => selected.has(matchKey(match))).length;
    return count === 0 ? "none" : count === matches.length ? "all" : "some";
}

/** Ticks all of these lines, or unticks them all when every one was ticked. */
export function toggleAll(matches: readonly CatalogMatch[], selected: ReadonlySet<string>): Set<string> {
    const next = new Set(selected);
    const untick = tickedOf(matches, selected) === "all";
    for (const match of matches) {
        if (untick) next.delete(matchKey(match));
        else next.add(matchKey(match));
    }
    return next;
}

export function toggleOne(match: CatalogMatch, selected: ReadonlySet<string>): Set<string> {
    const next = new Set(selected);
    if (!next.delete(matchKey(match))) next.add(matchKey(match));
    return next;
}

/** What to send: the ticked lines that are still shown. */
export function pairsToSwap(review: Review, selected: ReadonlySet<string>): CatalogSwap[] {
    return [...review.groups.flatMap((group) => group.matches), ...review.doubts]
        .filter((match) => selected.has(matchKey(match)))
        .map((match) => ({ trackId: match.trackId, catalogTrackId: match.catalogTrackId }));
}

/** The review without lines that were swapped or declined. */
export function withoutFiles(matches: readonly CatalogMatch[], fileIds: ReadonlySet<string>): CatalogMatch[] {
    return matches.filter((match) => !fileIds.has(match.trackId));
}

/**
 * Why the listener can trust a line, when it is not simply the same names:
 * `sound` and `code` identify the recording whatever the file is called;
 * `renamed` says the names differ slightly. Null when there is nothing to add.
 */
export function proofOf(match: CatalogMatch): "sound" | "code" | "renamed" | null {
    if (match.reason === "sound" || match.reason === "code") return match.namesDiffer ? match.reason : null;
    return match.namesDiffer ? "renamed" : null;
}

/** Each release track once, without those the listener said "Not now" to on this browser. */
export function newMatches(matches: readonly CatalogMatch[], dismissed: ReadonlySet<string>): CatalogMatch[] {
    return matches.filter((match) => !dismissed.has(matchKey(match)));
}
