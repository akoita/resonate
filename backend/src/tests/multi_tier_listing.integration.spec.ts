/**
 * Multi-tier listing in one transaction — Integration Test (#2041)
 *
 * An artist lists one stem under several license tiers in a single batched
 * UserOperation (one StemMarketplaceV2.list() per tier). Each indexed
 * StemListing must carry the tier its own list() call was made for, whether
 * the client's notify-listing call reaches the backend before or after the
 * indexer, and whatever order the Listed handlers run in.
 *
 * Real EventBus + real ContractsService + real MetadataController against
 * Testcontainer Postgres; only the IndexerService (RPC) is stubbed.
 *
 * Run: npm run test:integration -- multi_tier_listing
 */

import { prisma } from '../db/prisma';
import { EventBus } from '../modules/shared/event_bus';
import { ContractsService } from '../modules/contracts/contracts.service';
import { MetadataController } from '../modules/contracts/metadata.controller';
import { reconcileIndexedListingsWithIntents } from '../modules/contracts/listing-intent-matching';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ContractStemListedEvent, ContractStemSoldEvent } from '../events/event_types';

const P = `mtl_${Date.now()}_`;
const CHAIN_ID = 31337;
const MARKETPLACE = '0x' + 'e'.repeat(40);
const SELLER = ('0x' + 'a7'.repeat(20)).toLowerCase();
const OTHER_SELLER = ('0x' + 'c9'.repeat(20)).toLowerCase();
const asUser = (address: string) => ({ user: { userId: address, role: 'listener' } });
const STABLECOIN = ('0x' + '5'.repeat(40)).toLowerCase();
const ZERO = '0x0000000000000000000000000000000000000000';
// Token ids unique to this run so supersession never crosses other suites.
const TOKEN_BASE = 7_000_000 + Math.floor(Math.random() * 1_000_000) * 10;

const tx = (label: string) => `0x${P}${label}`;

async function waitForListing(transactionHash: string, listingId: bigint, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listing = await prisma.stemListing.findFirst({ where: { transactionHash, listingId } });
    if (listing) return listing;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`listing ${listingId} of ${transactionHash} was not indexed`);
}

describe('Multi-tier listing in one transaction (#2041)', () => {
  let eventBus: EventBus;
  let contractsService: ContractsService;
  let controller: MetadataController;
  let indexerService: { indexTransaction: jest.Mock };
  let stemId: string;
  let previousIndexerChainId: string | undefined;
  let previousAaChainId: string | undefined;

  const userId = `${P}user`;
  const artistId = `${P}artist`;
  const releaseId = `${P}release`;
  const trackId = `${P}track`;
  const aiTrackId = `${P}ai_track`;

  beforeAll(async () => {
    previousIndexerChainId = process.env.INDEXER_CHAIN_ID;
    previousAaChainId = process.env.AA_CHAIN_ID;
    process.env.INDEXER_CHAIN_ID = String(CHAIN_ID);
    process.env.AA_CHAIN_ID = String(CHAIN_ID);

    await prisma.user.create({ data: { id: userId, email: `${P}@test.resonate` } });
    await prisma.artist.create({
      data: { id: artistId, userId, displayName: 'Tier Artist', payoutAddress: SELLER },
    });
    await prisma.release.create({
      data: { id: releaseId, title: 'Tier Release', artistId, status: 'published' },
    });
    await prisma.track.create({ data: { id: trackId, title: 'Tier Track', releaseId, position: 1 } });
    const stem = await prisma.stem.create({
      // An official stem: the only kind sold for personal use (#3134).
      data: { trackId, type: 'vocals', uri: '/catalog/stems/tier_vocals.mp3', source: 'official' },
    });
    stemId = stem.id;

    eventBus = new EventBus();
    contractsService = new ContractsService(eventBus as any, {} as any);
    (contractsService as any).subscribeToContractEvents();
    indexerService = { indexTransaction: jest.fn().mockResolvedValue({ processed: 0 }) };
    controller = new MetadataController(contractsService, indexerService as any, undefined as any, eventBus);
  });

  afterAll(async () => {
    if (previousIndexerChainId === undefined) delete process.env.INDEXER_CHAIN_ID;
    else process.env.INDEXER_CHAIN_ID = previousIndexerChainId;
    if (previousAaChainId === undefined) delete process.env.AA_CHAIN_ID;
    else process.env.AA_CHAIN_ID = previousAaChainId;

    const ours = { transactionHash: { startsWith: `0x${P}` } };
    await prisma.stemPurchase.deleteMany({ where: ours }).catch(() => {});
    await prisma.stemListing.deleteMany({ where: ours }).catch(() => {});
    await prisma.stemListingIntent.deleteMany({ where: ours }).catch(() => {});
    await prisma.contractEvent.deleteMany({ where: ours }).catch(() => {});
    await prisma.stem.deleteMany({ where: { trackId: { in: [trackId, aiTrackId] } } }).catch(() => {});
    await prisma.track.deleteMany({ where: { releaseId } }).catch(() => {});
    await prisma.release.delete({ where: { id: releaseId } }).catch(() => {});
    await prisma.artist.delete({ where: { id: artistId } }).catch(() => {});
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
  });

  /** What the indexer persists for a Listed log before publishing it. */
  async function seedRawListed(
    transactionHash: string,
    logIndex: number,
    listingId: bigint,
    tokenId: number,
    seller = SELLER,
  ) {
    await prisma.contractEvent.create({
      data: {
        eventName: 'Listed',
        chainId: CHAIN_ID,
        contractAddress: MARKETPLACE,
        transactionHash,
        logIndex,
        blockNumber: 10n,
        blockHash: '0x' + 'b'.repeat(64),
        args: {
          listingId: listingId.toString(),
          // viem decodes addresses checksummed; matching is case-insensitive.
          seller: seller.toUpperCase().replace(/^0X/, '0x'),
          tokenId: String(tokenId),
          amount: '1',
          price: '1',
        },
      },
    });
  }

  async function publishListed(
    transactionHash: string,
    listingId: bigint,
    tokenId: number,
    opts: { logIndex?: number; pricePerUnit?: string; amount?: string; seller?: string } = {},
  ) {
    const event: ContractStemListedEvent = {
      eventName: 'contract.stem_listed',
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      listingId: listingId.toString(),
      sellerAddress: opts.seller ?? SELLER,
      tokenId: String(tokenId),
      amount: opts.amount ?? '1',
      pricePerUnit: opts.pricePerUnit ?? '1',
      paymentToken: ZERO,
      expiresAt: String(Math.floor(Date.now() / 1000) + 86400),
      chainId: CHAIN_ID,
      contractAddress: MARKETPLACE,
      transactionHash,
      logIndex: opts.logIndex,
      blockNumber: '10',
    };
    eventBus.publish(event);
    return waitForListing(transactionHash, listingId);
  }

  /** The mint record the indexer writes: it ties a token to its stem. */
  function mintFor(mintedStemId: string, tokenId: number, label: string) {
    return prisma.stemNftMint.create({
      data: {
        stemId: mintedStemId,
        tokenId: BigInt(tokenId),
        chainId: CHAIN_ID,
        contractAddress: MARKETPLACE,
        creatorAddress: SELLER,
        royaltyBps: 500,
        remixable: true,
        metadataUri: `https://metadata.example/${mintedStemId}`,
        transactionHash: tx(label),
        blockNumber: 9n,
        mintedAt: new Date(),
      },
    });
  }

  function notifyTiers(
    transactionHash: string,
    tokenId: number,
    tiers: Array<{ licenseType: 'personal' | 'remix'; pricePerUnit: string; ordinal: number; listingId?: string }>,
    seller = SELLER,
  ) {
    return controller.notifyListingCreated(asUser(seller), {
      tokenId: String(tokenId),
      chainId: CHAIN_ID,
      sellerAddress: seller,
      paymentToken: STABLECOIN,
      durationSeconds: '86400',
      transactionHash,
      stemId,
      tiers: tiers.map((tier) => ({ ...tier, amount: '1' })),
    });
  }

  it('stores one intent per tier and maps each listing by its on-chain listingId (notify first)', async () => {
    const token = TOKEN_BASE + 1;
    const hash = tx('by_listing_id');
    await mintFor(stemId, token, 'by_listing_id_mint');
    const result = await notifyTiers(hash, token, [
      { licenseType: 'personal', pricePerUnit: '1000', ordinal: 0, listingId: '501' },
      { licenseType: 'remix', pricePerUnit: '5000', ordinal: 1, listingId: '502' },
    ]);
    expect(result.success).toBe(true);

    const intents = await prisma.stemListingIntent.findMany({
      where: { transactionHash: hash },
      orderBy: { logOrdinal: 'asc' },
    });
    expect(intents.map((i) => [i.licenseType, i.logOrdinal, i.listingId, i.pricePerUnit])).toEqual([
      ['personal', 0, 501n, '1000'],
      ['remix', 1, 502n, '5000'],
    ]);

    // Listing ids decide, even when handled out of log order and without raw rows.
    const remix = await publishListed(hash, 502n, token);
    const personal = await publishListed(hash, 501n, token);
    expect(remix.licenseType).toBe('remix');
    expect(personal.licenseType).toBe('personal');
    expect(remix.paymentToken).toBe(STABLECOIN);
    expect(remix.stemId).toBe(stemId);
    expect(remix.status).toBe('active');
    expect(personal.status).toBe('active');
    await prisma.stemNftMint.deleteMany({ where: { stemId } });
  });

  it('maps each listing by its log ordinal when the client had no listing ids, handled out of log order', async () => {
    const token = TOKEN_BASE + 2;
    const otherToken = TOKEN_BASE + 3;
    const hash = tx('by_ordinal');
    // Tier array order deliberately differs from the on-chain call order.
    await notifyTiers(hash, token, [
      { licenseType: 'personal', pricePerUnit: '9000', ordinal: 1 },
      { licenseType: 'remix', pricePerUnit: '5000', ordinal: 0 },
    ]);

    // Receipt: token's first list() (id 41), an unrelated token (id 42), token's second list() (id 43).
    await seedRawListed(hash, 2, 41n, token);
    await seedRawListed(hash, 3, 42n, otherToken);
    await seedRawListed(hash, 4, 43n, token);

    const second = await publishListed(hash, 43n, token, { logIndex: 4 });
    const first = await publishListed(hash, 41n, token, { logIndex: 2 });
    expect(first.licenseType).toBe('remix');
    expect(second.licenseType).toBe('personal');
    expect(first.status).toBe('active');
    expect(second.status).toBe('active');
  });

  it('reconciles already-indexed listings per tier when notify arrives after the indexer', async () => {
    const token = TOKEN_BASE + 4;
    const hash = tx('index_first');
    await seedRawListed(hash, 0, 71n, token);
    await seedRawListed(hash, 1, 72n, token);
    await publishListed(hash, 71n, token, { logIndex: 0, pricePerUnit: '1000', amount: '3' });
    await publishListed(hash, 72n, token, { logIndex: 1, pricePerUnit: '5000', amount: '3' });

    const before = await prisma.stemListing.findMany({ where: { transactionHash: hash } });
    expect(before.map((l) => l.licenseType)).toEqual(['personal', 'personal']);

    // Client prices/amounts differ from the chain: the chain values must win.
    await notifyTiers(hash, token, [
      { licenseType: 'personal', pricePerUnit: '1', ordinal: 0 },
      { licenseType: 'remix', pricePerUnit: '2', ordinal: 1 },
    ]);

    const after = await prisma.stemListing.findMany({
      where: { transactionHash: hash },
      orderBy: { listingId: 'asc' },
    });
    expect(after.map((l) => [l.listingId, l.licenseType, l.pricePerUnit, l.amount, l.sellerAddress, l.paymentToken, l.status])).toEqual([
      [71n, 'personal', '1000', 3n, SELLER, STABLECOIN, 'active'],
      [72n, 'remix', '5000', 3n, SELLER, STABLECOIN, 'active'],
    ]);
    expect(indexerService.indexTransaction).toHaveBeenCalledWith(hash, CHAIN_ID);
  });

  it('reconciles by listing id without raw log rows', async () => {
    const token = TOKEN_BASE + 5;
    const hash = tx('index_first_ids');
    await publishListed(hash, 81n, token);
    await publishListed(hash, 82n, token);

    await notifyTiers(hash, token, [
      { licenseType: 'personal', pricePerUnit: '9000', ordinal: 0, listingId: '82' },
      { licenseType: 'remix', pricePerUnit: '5000', ordinal: 1, listingId: '81' },
    ]);

    const after = await prisma.stemListing.findMany({
      where: { transactionHash: hash },
      orderBy: { listingId: 'asc' },
    });
    expect(after.map((l) => [l.listingId, l.licenseType])).toEqual([
      [81n, 'remix'],
      [82n, 'personal'],
    ]);
  });

  it('hydrates native fallback rows with the payment asset only, keeping chain prices', async () => {
    const token = TOKEN_BASE + 6;
    const hash = tx('hydrate');
    for (const [listingId, licenseType, chainPrice] of [[91n, 'personal', '1000'], [92n, 'remix', '5000']] as const) {
      await prisma.stemListing.create({
        data: {
          listingId,
          stemId,
          tokenId: BigInt(token),
          chainId: CHAIN_ID,
          contractAddress: MARKETPLACE,
          sellerAddress: SELLER,
          pricePerUnit: chainPrice,
          amount: 1n,
          paymentToken: ZERO,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          transactionHash: hash,
          blockNumber: 10n,
          licenseType,
          status: 'active',
          listedAt: new Date(),
        },
      });
    }
    for (const [licenseType, pricePerUnit, logOrdinal] of [['personal', '7', 0], ['remix', '8', 1]] as const) {
      await prisma.stemListingIntent.create({
        data: {
          transactionHash: hash,
          tokenId: BigInt(token),
          chainId: CHAIN_ID,
          stemId,
          sellerAddress: SELLER,
          pricePerUnit,
          amount: 1n,
          paymentToken: STABLECOIN,
          licenseType,
          logOrdinal,
        },
      });
    }

    const listings = await contractsService.getListings({ chainId: CHAIN_ID, stemId, limit: 100 });
    const byId = new Map(listings.filter((l) => l.transactionHash === hash).map((l) => [l.listingId, l]));
    expect(byId.get(91n)?.pricePerUnit).toBe('1000');
    expect(byId.get(92n)?.pricePerUnit).toBe('5000');
    expect(byId.get(91n)?.paymentToken).toBe(STABLECOIN);
    expect(byId.get(92n)?.paymentToken).toBe(STABLECOIN);
  });

  it('keeps the legacy single-tier body, and supersedes only the same tier of the same seller', async () => {
    const token = TOKEN_BASE + 7;
    const legacy = (hash: string, licenseType: 'personal' | 'remix', price: string) =>
      controller.notifyListingCreated(asUser(SELLER), {
        tokenId: String(token),
        chainId: CHAIN_ID,
        sellerAddress: SELLER,
        price,
        amount: '1',
        paymentToken: STABLECOIN,
        durationSeconds: '86400',
        transactionHash: hash,
        stemId,
        licenseType,
      });

    await legacy(tx('legacy_1'), 'remix', '5000');
    const legacyIntent = await prisma.stemListingIntent.findFirst({ where: { transactionHash: tx('legacy_1') } });
    expect(legacyIntent).toMatchObject({ licenseType: 'remix', logOrdinal: null, listingId: null, pricePerUnit: '5000' });
    const first = await publishListed(tx('legacy_1'), 101n, token);
    expect(first.licenseType).toBe('remix');

    // A different tier from the same seller leaves the remix listing active.
    await legacy(tx('legacy_2'), 'personal', '1000');
    const personal = await publishListed(tx('legacy_2'), 102n, token);
    expect(personal.licenseType).toBe('personal');
    expect((await prisma.stemListing.findUnique({ where: { id: first.id } }))!.status).toBe('active');

    // Relisting the same tier supersedes the older remix listing only.
    await legacy(tx('legacy_3'), 'remix', '6000');
    const relisted = await publishListed(tx('legacy_3'), 103n, token);
    expect(relisted.licenseType).toBe('remix');
    expect((await prisma.stemListing.findUnique({ where: { id: first.id } }))!.status).toBe('cancelled');
    expect((await prisma.stemListing.findUnique({ where: { id: personal.id } }))!.status).toBe('active');
  });

  it('rejects malformed tiers with 400 before writing anything', async () => {
    const hash = tx('invalid');
    const base = {
      tokenId: String(TOKEN_BASE + 8),
      chainId: CHAIN_ID,
      sellerAddress: SELLER,
      transactionHash: hash,
      stemId,
    };
    await expect(controller.notifyListingCreated(asUser(SELLER), {
      ...base,
      tiers: [
        { licenseType: 'remix', pricePerUnit: '1', amount: '1', ordinal: 0 },
        { licenseType: 'remix', pricePerUnit: '2', amount: '1', ordinal: 1 },
      ],
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.notifyListingCreated(asUser(SELLER), {
      ...base,
      tiers: [
        { licenseType: 'personal', pricePerUnit: '1', amount: '1', ordinal: 0 },
        { licenseType: 'remix', pricePerUnit: '2', amount: '1', ordinal: 0 },
      ],
    })).rejects.toBeInstanceOf(BadRequestException);
    // A caller notifying for someone else's address is refused.
    await expect(controller.notifyListingCreated(asUser(SELLER), {
      ...base,
      sellerAddress: OTHER_SELLER,
      licenseType: 'remix',
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(await prisma.stemListingIntent.count({ where: { transactionHash: hash } })).toBe(0);
  });

  it('links the stem to the token only for its own artist or an operator', async () => {
    const linkNotify = (req: any, sellerAddress: string, tokenId: number) =>
      controller.notifyListingCreated(req, {
        tokenId: String(tokenId),
        chainId: CHAIN_ID,
        sellerAddress,
        paymentToken: STABLECOIN,
        transactionHash: tx(`link_${tokenId}`),
        stemId,
        licenseType: 'personal',
        pricePerUnit: '1',
        amount: '1',
      } as any);
    const ipnftId = async () =>
      (await prisma.stem.findUniqueOrThrow({ where: { id: stemId }, select: { ipnftId: true } })).ipnftId;
    await prisma.stem.update({ where: { id: stemId }, data: { ipnftId: null } });

    // Another signed-in seller cannot point this stem at their token.
    await linkNotify(asUser(OTHER_SELLER), OTHER_SELLER, TOKEN_BASE + 20);
    expect(await ipnftId()).toBeNull();

    // The stem's own artist (whose wallet is the seller) can.
    const wallet = await prisma.wallet.create({
      data: { userId, address: SELLER, chainId: CHAIN_ID },
    });
    try {
      await linkNotify(asUser(userId), SELLER, TOKEN_BASE + 21);
      expect(await ipnftId()).toBe(String(TOKEN_BASE + 21));
    } finally {
      await prisma.wallet.delete({ where: { id: wallet.id } });
    }

    // An operator may relink it for support.
    await linkNotify({ user: { userId: 'operator-user', role: 'operator' } }, SELLER, TOKEN_BASE + 22);
    expect(await ipnftId()).toBe(String(TOKEN_BASE + 22));
  });

  describe('the stem a listing belongs to', () => {
    let mintedStemId: string;
    const MINTED_TOKEN = TOKEN_BASE + 60;
    const UNMINTED_TOKEN = TOKEN_BASE + 61;

    beforeAll(async () => {
      const minted = await prisma.stem.create({
        data: { trackId, type: 'bass', uri: '/catalog/stems/tier_bass.mp3', source: 'official' },
      });
      mintedStemId = minted.id;
      await mintFor(mintedStemId, MINTED_TOKEN, 'owning_stem_mint');
    });

    afterAll(async () => {
      await prisma.stemNftMint.deleteMany({ where: { stemId: mintedStemId } }).catch(() => {});
    });

    const notifyNaming = (req: any, seller: string, tokenId: number, hash: string, namedStemId: string) =>
      controller.notifyListingCreated(req, {
        tokenId: String(tokenId),
        chainId: CHAIN_ID,
        sellerAddress: seller,
        paymentToken: STABLECOIN,
        durationSeconds: '86400',
        transactionHash: hash,
        stemId: namedStemId,
        tiers: [{ licenseType: 'remix', pricePerUnit: '5000', amount: '1', ordinal: 0, listingId: undefined }],
      } as any);
    const intentStem = async (hash: string) =>
      (await prisma.stemListingIntent.findFirstOrThrow({ where: { transactionHash: hash } })).stemId;

    it('is the stem the token was minted for, whatever stem the notify names (notify first)', async () => {
      const hash = tx('minted_notify_first');
      await notifyNaming(asUser(OTHER_SELLER), OTHER_SELLER, MINTED_TOKEN, hash, stemId);
      expect(await intentStem(hash)).toBe(mintedStemId);

      const listing = await publishListed(hash, 601n, MINTED_TOKEN, { seller: OTHER_SELLER });
      expect(listing.stemId).toBe(mintedStemId);
      expect(listing.licenseType).toBe('remix');
    });

    it('stays the minted stem when the notify arrives after the indexer', async () => {
      const hash = tx('minted_index_first');
      const indexed = await publishListed(hash, 602n, MINTED_TOKEN, { seller: OTHER_SELLER });
      expect(indexed.stemId).toBe(mintedStemId);

      await notifyNaming(asUser(OTHER_SELLER), OTHER_SELLER, MINTED_TOKEN, hash, stemId);
      const listing = await prisma.stemListing.findFirstOrThrow({ where: { transactionHash: hash } });
      expect(listing.stemId).toBe(mintedStemId);
      // The tier still comes from the seller's own notify.
      expect(listing.licenseType).toBe('remix');
    });

    it('stays the minted stem when a stored intent names another one', async () => {
      const hash = tx('minted_stored_intent');
      await publishListed(hash, 603n, MINTED_TOKEN, { seller: OTHER_SELLER });
      await prisma.stemListingIntent.create({
        data: {
          transactionHash: hash,
          tokenId: BigInt(MINTED_TOKEN),
          chainId: CHAIN_ID,
          sellerAddress: OTHER_SELLER,
          licenseType: 'remix',
          stemId,
          pricePerUnit: '5000',
          paymentToken: STABLECOIN,
          listingId: 603n,
        },
      });
      await reconcileIndexedListingsWithIntents({
        transactionHash: hash,
        tokenId: BigInt(MINTED_TOKEN),
        chainId: CHAIN_ID,
      });
      const listing = await prisma.stemListing.findFirstOrThrow({ where: { transactionHash: hash } });
      expect(listing.stemId).toBe(mintedStemId);
      expect(listing.licenseType).toBe('remix');
    });

    it('without a mint record, is the named stem only for the stem\'s own artist or an operator', async () => {
      await prisma.stem.update({ where: { id: stemId }, data: { ipnftId: null } });

      // Another seller's tiers are recorded, but under no stem.
      const foreign = tx('unminted_foreign');
      await notifyNaming(asUser(OTHER_SELLER), OTHER_SELLER, UNMINTED_TOKEN, foreign, stemId);
      expect(await intentStem(foreign)).toBeNull();
      const foreignListing = await publishListed(foreign, 604n, UNMINTED_TOKEN, { seller: OTHER_SELLER });
      expect(foreignListing.stemId).toBeNull();
      expect(foreignListing.licenseType).toBe('remix');

      // A late notify does not attach the stem either.
      await notifyNaming(asUser(OTHER_SELLER), OTHER_SELLER, UNMINTED_TOKEN, foreign, stemId);
      expect(
        (await prisma.stemListing.findFirstOrThrow({ where: { transactionHash: foreign } })).stemId,
      ).toBeNull();

      // The stem's own artist links it before the mint is indexed.
      const own = tx('unminted_own');
      const wallet = await prisma.wallet.create({ data: { userId, address: SELLER, chainId: CHAIN_ID } });
      try {
        await notifyNaming(asUser(userId), SELLER, UNMINTED_TOKEN + 1, own, stemId);
      } finally {
        await prisma.wallet.delete({ where: { id: wallet.id } });
      }
      expect(await intentStem(own)).toBe(stemId);

      // So may an operator, for support.
      const support = tx('unminted_support');
      await notifyNaming({ user: { userId: 'operator-user', role: 'operator' } }, SELLER, UNMINTED_TOKEN + 2, support, stemId);
      expect(await intentStem(support)).toBe(stemId);
      await prisma.stem.update({ where: { id: stemId }, data: { ipnftId: null } });
    });
  });

  it('ignores an intent from a different seller than the on-chain listing', async () => {
    const token = TOKEN_BASE + 9;
    const hash = tx('foreign_seller');
    // Another account records a remix intent for the same tx/token.
    await notifyTiers(hash, token, [
      { licenseType: 'remix', pricePerUnit: '9', ordinal: 0, listingId: '201' },
    ], OTHER_SELLER);

    const listing = await publishListed(hash, 201n, token);
    expect(listing.licenseType).toBe('personal');
    expect(listing.paymentToken).toBe(ZERO);

    // ...and reconciliation does not apply it either.
    await controller.notifyListingCreated(asUser(OTHER_SELLER), {
      tokenId: String(token),
      chainId: CHAIN_ID,
      sellerAddress: OTHER_SELLER,
      paymentToken: STABLECOIN,
      transactionHash: hash,
      stemId,
      tiers: [{ licenseType: 'remix', pricePerUnit: '9', amount: '1', ordinal: 0, listingId: '201' }],
    });
    const after = await prisma.stemListing.findUnique({ where: { id: listing.id } });
    expect(after!.licenseType).toBe('personal');
    expect(after!.paymentToken).toBe(ZERO);
  });

  it('lets a corrected single-tier retry win over the earlier tier', async () => {
    const token = TOKEN_BASE + 10;
    const hash = tx('legacy_retry');
    const notify = (licenseType: 'personal' | 'remix') =>
      controller.notifyListingCreated(asUser(SELLER), {
        tokenId: String(token),
        chainId: CHAIN_ID,
        sellerAddress: SELLER,
        price: '1000',
        amount: '1',
        paymentToken: STABLECOIN,
        transactionHash: hash,
        stemId,
        licenseType,
      });

    await notify('personal');
    const indexed = await publishListed(hash, 301n, token);
    expect(indexed.licenseType).toBe('personal');

    await notify('remix');
    const intents = await prisma.stemListingIntent.findMany({ where: { transactionHash: hash } });
    expect(intents.map((i) => i.licenseType)).toEqual(['remix']);
    const after = await prisma.stemListing.findUnique({ where: { id: indexed.id } });
    expect(after!.licenseType).toBe('remix');
  });

  it('replaces every earlier intent of the seller when a tiers notify arrives', async () => {
    const token = TOKEN_BASE + 11;
    const hash = tx('tiers_replace');
    await notifyTiers(hash, token, [
      { licenseType: 'personal', pricePerUnit: '1', ordinal: 0 },
      { licenseType: 'remix', pricePerUnit: '2', ordinal: 1 },
    ]);
    await notifyTiers(hash, token, [
      { licenseType: 'remix', pricePerUnit: '3', ordinal: 0 },
      { licenseType: 'personal', pricePerUnit: '4', ordinal: 1 },
    ]);
    const intents = await prisma.stemListingIntent.findMany({
      where: { transactionHash: hash },
      orderBy: { logOrdinal: 'asc' },
    });
    expect(intents.map((i) => [i.licenseType, i.logOrdinal, i.sellerAddress])).toEqual([
      ['remix', 0, SELLER],
      ['personal', 1, SELLER],
    ]);
  });

  it('refuses the Commercial tier: no listing intent, and an older intent is indexed as refused (#3133)', async () => {
    const token = TOKEN_BASE + 80;
    const hash = tx('commercial_refused');
    // Business use is a request to the artist, so the intent is a 400.
    await expect(
      controller.notifyListingCreated(asUser(SELLER), {
        tokenId: String(token),
        chainId: CHAIN_ID,
        sellerAddress: SELLER,
        paymentToken: STABLECOIN,
        durationSeconds: '86400',
        transactionHash: hash,
        stemId,
        tiers: [{ licenseType: 'commercial', pricePerUnit: '9000', amount: '1', ordinal: 0 }] as any,
      }),
    ).rejects.toMatchObject({ response: { code: 'license_by_request' } });
    expect(await prisma.stemListingIntent.count({ where: { transactionHash: hash } })).toBe(0);

    // An intent stored before the rule still names the tier: the indexer
    // keeps the row for audit and never offers it.
    await prisma.stemListingIntent.create({
      data: {
        transactionHash: hash,
        tokenId: BigInt(token),
        stemId,
        chainId: CHAIN_ID,
        sellerAddress: SELLER,
        pricePerUnit: '9000',
        amount: 1n,
        paymentToken: STABLECOIN,
        licenseType: 'commercial',
        logOrdinal: 0,
        listingId: 800n,
      },
    });
    const listing = await publishListed(hash, 800n, token);
    expect(listing.licenseType).toBe('commercial');
    expect(listing.status).toBe('refused');
    expect(listing.cancelledAt).not.toBeNull();

    // The seller still sees it, flagged as open on the chain so the listings
    // page can offer the cancel action; it can never be listed again.
    const owned = await controller.getOwnerListings(
      asUser(SELLER), SELLER, String(CHAIN_ID), 'all', undefined, undefined, '100',
    );
    const row = owned.listings.find((item: any) => item.listingId === '800') as any;
    expect(row).toMatchObject({ openOnChain: true, relistable: false });
    // The public marketplace never returns it.
    const publicListings = await controller.getListings(
      undefined, SELLER, String(CHAIN_ID), undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, '100',
    );
    expect(publicListings.listings.some((item: any) => item.listingId === '800')).toBe(false);
  });

  describe('a separated part (#3134)', () => {
    let separatedStemId: string;
    const SEPARATED_TOKEN = TOKEN_BASE + 85;

    beforeAll(async () => {
      const separated = await prisma.stem.create({
        data: {
          trackId,
          type: 'drums',
          uri: '/catalog/stems/tier_drums.mp3',
          source: 'separated',
          ipnftId: String(SEPARATED_TOKEN),
        },
      });
      separatedStemId = separated.id;
      // The mint record is what ties the token to its stem.
      await prisma.stemNftMint.create({
        data: {
          stemId: separatedStemId,
          tokenId: BigInt(SEPARATED_TOKEN),
          chainId: CHAIN_ID,
          contractAddress: MARKETPLACE,
          creatorAddress: SELLER,
          royaltyBps: 500,
          remixable: true,
          metadataUri: `https://metadata.example/${separatedStemId}`,
          transactionHash: tx('separated_mint'),
          blockNumber: 9n,
          mintedAt: new Date(),
        },
      });
    });

    afterAll(async () => {
      await prisma.stemNftMint.deleteMany({ where: { stemId: separatedStemId } }).catch(() => {});
    });

    function notifySeparated(
      transactionHash: string,
      tiers: Array<{ licenseType: 'personal' | 'remix'; ordinal: number; listingId?: string }>,
      // A client can name another stem; the stem the token was minted for decides.
      claimedStemId = separatedStemId,
    ) {
      return controller.notifyListingCreated(asUser(SELLER), {
        tokenId: String(SEPARATED_TOKEN),
        chainId: CHAIN_ID,
        sellerAddress: SELLER,
        paymentToken: STABLECOIN,
        durationSeconds: '86400',
        transactionHash,
        stemId: claimedStemId,
        tiers: tiers.map((tier) => ({ ...tier, pricePerUnit: '5000', amount: '1' })),
      });
    }

    it('refuses the Personal tier at the intent, alone or beside Remix, whatever stem the client names', async () => {
      const hash = tx('separated_personal');
      const cases: Array<Parameters<typeof notifySeparated>[1]> = [
        [{ licenseType: 'personal', ordinal: 0 }],
        [{ licenseType: 'personal', ordinal: 0 }, { licenseType: 'remix', ordinal: 1 }],
      ];
      for (const tiers of cases) {
        for (const claimed of [separatedStemId, stemId]) {
          await expect(notifySeparated(hash, tiers, claimed)).rejects.toMatchObject({
            response: {
              code: 'separated_stem_not_sold',
              message: expect.stringContaining('Remix licence'),
            },
          });
        }
      }
      // The legacy single-tier body defaults to the Personal tier.
      await expect(
        controller.notifyListingCreated(asUser(SELLER), {
          tokenId: String(SEPARATED_TOKEN),
          chainId: CHAIN_ID,
          sellerAddress: SELLER,
          price: '1000',
          amount: '1',
          paymentToken: STABLECOIN,
          durationSeconds: '86400',
          transactionHash: hash,
          stemId: separatedStemId,
        }),
      ).rejects.toMatchObject({ response: { code: 'separated_stem_not_sold' } });
      expect(await prisma.stemListingIntent.count({ where: { transactionHash: hash } })).toBe(0);
    });

    it('lists the Remix tier, and the indexer offers it', async () => {
      const hash = tx('separated_remix');
      const result = await notifySeparated(hash, [{ licenseType: 'remix', ordinal: 0, listingId: '851' }]);
      expect(result.success).toBe(true);

      const listing = await publishListed(hash, 851n, SEPARATED_TOKEN);
      expect(listing).toMatchObject({ licenseType: 'remix', status: 'active', stemId: separatedStemId });
      expect(listing.cancelledAt).toBeNull();

      const publicListings = await controller.getListings(
        'active', undefined, undefined, undefined, undefined, undefined, undefined,
        undefined, undefined, undefined, undefined, undefined, undefined, separatedStemId,
      );
      expect(publicListings.listings.map((item: any) => item.listingId)).toEqual(['851']);
    });

    it('refuses a Personal listing made on the chain, and never offers or relists it', async () => {
      // No intent: the chain cannot know the tier, so the default applies.
      const direct = await publishListed(tx('separated_direct'), 852n, SEPARATED_TOKEN, {
        seller: OTHER_SELLER,
      });
      expect(direct).toMatchObject({ licenseType: 'personal', status: 'refused', stemId: separatedStemId });
      expect(direct.cancelledAt).not.toBeNull();

      // An intent stored before the rule names the Personal tier: same refusal.
      const hash = tx('separated_old_intent');
      await prisma.stemListingIntent.create({
        data: {
          transactionHash: hash,
          tokenId: BigInt(SEPARATED_TOKEN),
          stemId: separatedStemId,
          chainId: CHAIN_ID,
          sellerAddress: OTHER_SELLER,
          pricePerUnit: '1000',
          amount: 1n,
          paymentToken: STABLECOIN,
          licenseType: 'personal',
          logOrdinal: 0,
          listingId: 853n,
        },
      });
      const stored = await publishListed(hash, 853n, SEPARATED_TOKEN, { seller: OTHER_SELLER });
      expect(stored).toMatchObject({ licenseType: 'personal', status: 'refused' });

      const publicListings = await controller.getListings(
        undefined, OTHER_SELLER, String(CHAIN_ID), undefined, undefined, undefined, undefined,
        undefined, undefined, undefined, undefined, '100',
      );
      const offered = publicListings.listings.map((item: any) => item.listingId);
      expect(offered).not.toContain('852');
      expect(offered).not.toContain('853');

      // The seller still sees both, open on the chain so they can cancel.
      const owned = await controller.getOwnerListings(
        asUser(OTHER_SELLER), OTHER_SELLER, String(CHAIN_ID), 'all', undefined, undefined, '100',
      );
      for (const listingId of ['852', '853']) {
        const row = owned.listings.find((item: any) => item.listingId === listingId) as any;
        expect(row).toMatchObject({ openOnChain: true, relistable: false });
      }
    });

    it('restores a Remix listing indexed before its intent, and only that one', async () => {
      const hash = tx('separated_index_first');
      await seedRawListed(hash, 0, 854n, SEPARATED_TOKEN);
      // Indexed first: no tier known yet, so the default (Personal) is refused.
      const early = await publishListed(hash, 854n, SEPARATED_TOKEN, { logIndex: 0 });
      expect(early).toMatchObject({ licenseType: 'personal', status: 'refused' });

      await notifySeparated(hash, [{ licenseType: 'remix', ordinal: 0 }]);

      const restored = await prisma.stemListing.findFirstOrThrow({
        where: { transactionHash: hash, listingId: 854n },
      });
      expect(restored).toMatchObject({ licenseType: 'remix', status: 'active', cancelledAt: null });

      // The rows refused for the Personal tier stay refused.
      const refused = await prisma.stemListing.findMany({
        where: { listingId: { in: [852n, 853n] }, chainId: CHAIN_ID, contractAddress: MARKETPLACE },
      });
      expect(refused.map((row) => row.status)).toEqual(['refused', 'refused']);
    });

    it('records a sale without the file: the licence is for Remix Studio, and an earlier purchase keeps its download', async () => {
      const BUYER = ('0x' + 'b4'.repeat(20)).toLowerCase();
      const sold = (listingId: bigint, name: string): ContractStemSoldEvent => ({
        eventName: 'contract.stem_sold',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        listingId: listingId.toString(),
        buyerAddress: BUYER,
        amount: '1',
        totalPaid: '5000',
        chainId: CHAIN_ID,
        contractAddress: MARKETPLACE,
        transactionHash: tx(name),
        logIndex: 0,
        blockNumber: '11',
      });
      const waitForPurchase = async (transactionHash: string) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const purchase = await prisma.stemPurchase.findFirst({ where: { transactionHash } });
          if (purchase) return purchase;
          await new Promise((r) => setTimeout(r, 50));
        }
        throw new Error(`purchase ${transactionHash} was not recorded`);
      };

      // The Remix listing sold in the app, and a refused Personal listing
      // bought on the chain around it: neither delivers the file.
      eventBus.publish(sold(851n, 'separated_sold_remix'));
      const remixPurchase = await waitForPurchase(tx('separated_sold_remix'));
      expect(remixPurchase).toMatchObject({ licenseType: 'remix', deliversFile: false });
      eventBus.publish(sold(852n, 'separated_sold_refused'));
      const refusedPurchase = await waitForPurchase(tx('separated_sold_refused'));
      expect(refusedPurchase).toMatchObject({ licenseType: 'personal', deliversFile: false });

      const held = (await contractsService.getStemsByOwner(BUYER)).find(
        (row: any) => row.id === separatedStemId,
      );
      expect(held).toMatchObject({ holding: 'purchased', licenseType: 'remix', deliversFile: false });

      // A purchase recorded before the rule carries the file (column default).
      await prisma.stemPurchase.create({
        data: {
          listingId: remixPurchase.listingId,
          buyerAddress: BUYER,
          amount: 1n,
          totalPaid: '1000',
          royaltyPaid: '0',
          protocolFeePaid: '0',
          sellerReceived: '0',
          licenseType: 'personal',
          transactionHash: tx('separated_bought_before'),
          logIndex: 0,
          blockNumber: 8n,
          purchasedAt: new Date(Date.now() - 86_400_000),
        },
      });
      const heldWithFile = (await contractsService.getStemsByOwner(BUYER)).find(
        (row: any) => row.id === separatedStemId,
      );
      expect(heldWithFile).toMatchObject({ deliversFile: true });

      // An official stem sold the same way delivers its file.
      const officialHash = tx('official_sold_listing');
      await notifyTiers(officialHash, TOKEN_BASE + 86, [
        { licenseType: 'personal', pricePerUnit: '1000', ordinal: 0, listingId: '860' },
      ]);
      await publishListed(officialHash, 860n, TOKEN_BASE + 86);
      eventBus.publish(sold(860n, 'official_sold'));
      expect(await waitForPurchase(tx('official_sold'))).toMatchObject({
        licenseType: 'personal',
        deliversFile: true,
      });
    });

    it('does not bring back a listing the seller cancelled or sold when a late intent arrives', async () => {
      const hash = tx('separated_cancelled');
      await seedRawListed(hash, 0, 855n, SEPARATED_TOKEN);
      await publishListed(hash, 855n, SEPARATED_TOKEN, { logIndex: 0 });
      await prisma.stemListing.updateMany({
        where: { transactionHash: hash, listingId: 855n },
        data: { status: 'cancelled' },
      });

      await notifySeparated(hash, [{ licenseType: 'remix', ordinal: 0 }]);

      const row = await prisma.stemListing.findFirstOrThrow({
        where: { transactionHash: hash, listingId: 855n },
      });
      expect(row.status).toBe('cancelled');
    });
  });

  it('refuses a new listing of a fully AI-generated track at indexing (ADR-BM-5 amendment)', async () => {
    const token = TOKEN_BASE + 90;
    await prisma.track.create({
      data: { id: aiTrackId, title: 'Generated Track', releaseId, position: 2, aiDisclosureLevel: 'ALL' },
    });
    const aiStem = await prisma.stem.create({
      data: { trackId: aiTrackId, type: 'vocals', uri: '/catalog/stems/ai_vocals.mp3', ipnftId: String(token) },
    });

    const listing = await publishListed(tx('fully_ai'), 900n, token);

    expect(listing.status).toBe('refused');
    expect(listing.cancelledAt).not.toBeNull();

    // A listing indexed before the rule stays in the table but is not offered.
    await prisma.stemListing.create({
      data: {
        listingId: 901n,
        tokenId: BigInt(token),
        chainId: CHAIN_ID,
        contractAddress: MARKETPLACE,
        sellerAddress: OTHER_SELLER,
        pricePerUnit: '1',
        amount: 1n,
        paymentToken: ZERO,
        expiresAt: new Date(Date.now() + 86_400_000),
        transactionHash: tx('fully_ai_legacy'),
        blockNumber: 9n,
        status: 'active',
        listedAt: new Date(),
        stemId: aiStem.id,
      },
    });
    const offered = await controller.getListings(
      'active', undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined, aiStem.id,
    );
    expect(offered.listings).toHaveLength(0);
  });
});
