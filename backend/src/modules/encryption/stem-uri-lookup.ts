import { prisma } from "../../db/prisma";

/** What `POST /encryption/decrypt` needs to know about the stem at a location. */
export interface StemAtUri {
  id: string;
  /** The stored location. The route reads the file from here, not from the request. */
  uri: string;
  mimeType: string | null;
  /** The metadata written when the stem was encrypted, access list included. */
  encryptionMetadata: string | null;
}

/**
 * The stem stored at `uri`, or null when there is none.
 *
 * `POST /encryption/decrypt` receives a location. Everything that decides
 * access and decryption (the stored metadata with its owner and allowed
 * addresses, the stored location, the format) is read from the stem's own
 * row. A request names a stem; it never describes one.
 *
 * A client may send a local stem's location resolved against the API origin,
 * so the path alone is tried too. A row that carries encryption metadata wins
 * when several rows share a location. A failed lookup throws: the route must
 * fail closed.
 */
export async function lookupStemAtUri(uri: string): Promise<StemAtUri | null> {
  const candidates = [uri];
  try {
    const parsed = new URL(uri);
    const path = `${parsed.pathname}${parsed.search}`;
    if (path.length > 1 && path !== uri) candidates.push(path);
  } catch {
    // Not an absolute URL: the value as sent is the only candidate.
  }
  const stems = await prisma.stem.findMany({
    where: { uri: { in: candidates } },
    select: { id: true, uri: true, mimeType: true, encryptionMetadata: true },
    orderBy: { id: "asc" },
    take: 10,
  });
  if (stems.length === 0) return null;
  return stems.find((stem) => !!stem.encryptionMetadata) ?? stems[0];
}

/** True when stored metadata is the AES form the provider can decrypt. */
export function isAesEncryptionMetadata(metadata: string | null | undefined): metadata is string {
  if (!metadata) return false;
  try {
    const parsed = JSON.parse(metadata);
    return !!parsed && typeof parsed === "object" && !!parsed.iv && !!parsed.authTag && !!parsed.keyId;
  } catch {
    return false;
  }
}
