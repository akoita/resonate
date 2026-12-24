import { prisma } from "../../db/prisma";

/**
 * Creates the account row the first time a signed-in wallet reaches a community
 * feature. The first page load of a new account sends several community reads at
 * once; an upsert reads before it inserts, so two of them could both insert and
 * the loser answered 500. Insert-or-skip is one statement and cannot race.
 */
export async function ensureWalletUser(userId: string): Promise<void> {
  await prisma.user.createMany({
    data: [{ id: userId, email: `${userId}@wallet.local` }],
    skipDuplicates: true,
  });
}
