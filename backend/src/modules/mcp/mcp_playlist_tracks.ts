import { prisma } from "../../db/prisma";

/**
 * A playlist stores each entry by the catalog track id, or by the listener's
 * own library row (its `LibraryTrack.id` or `clientKey`), as the web app does
 * for tracks saved to the library. Assistants must resolve both, or a playlist
 * that plays in full on the web loses tracks in the chat.
 *
 * Returns, in playlist order, the catalog track id behind each entry, or null
 * for an entry that is only a file on the listener's device.
 */
export async function playlistCatalogIds(userId: string, entries: string[]): Promise<Array<string | null>> {
  return (await playlistEntries(userId, entries)).map((entry) => entry.catalogId);
}

/** Each entry's catalog track id, and the title of an entry that is only a file on the device. */
export async function playlistEntries(
  userId: string,
  entries: string[],
): Promise<Array<{ catalogId: string | null; deviceTitle: string | null }>> {
  if (entries.length === 0) return [];
  const catalogRows = await prisma.track.findMany({ where: { id: { in: entries } }, select: { id: true } });
  const catalog = new Set(catalogRows.map((row) => row.id));
  const rest = entries.filter((id) => !catalog.has(id));
  const libraryRows = rest.length
    ? await prisma.libraryTrack.findMany({
        // Only this listener's own rows.
        where: { userId, OR: [{ id: { in: rest } }, { clientKey: { in: rest } }] },
        select: { id: true, clientKey: true, source: true, catalogTrackId: true, title: true },
      })
    : [];
  const byKey = new Map<string, { source: string; catalogTrackId: string | null; title: string }>();
  for (const row of libraryRows) {
    byKey.set(row.id, row);
    if (row.clientKey) byKey.set(row.clientKey, row);
  }
  return entries.map((id) => {
    if (catalog.has(id)) return { catalogId: id, deviceTitle: null };
    const row = byKey.get(id);
    // A listener's own file is never a catalog track, whatever its row carries (#2505).
    if (row?.catalogTrackId && row.source !== "local") return { catalogId: row.catalogTrackId, deviceTitle: null };
    return { catalogId: null, deviceTitle: row?.title ?? null };
  });
}
