/**
 * A passkey added to an email account (#2877): a row is written only for the
 * caller's own account, only once the chain shows that passkey on it, and only
 * when the account's main key is an email signer.
 */
import { prisma } from '../db/prisma';
import { AuthService } from '../modules/auth/auth.service';
import { ADDED_PASSKEY_VALIDATOR, AddedPasskeyService, addedPasskeyProofMessage } from '../modules/auth/added_passkey.service';
import { KERNEL_ECDSA_VALIDATOR } from '../modules/auth/email_sign_in_signer.service';

const BASE = BigInt(Date.now()) * 1000n;
const address = (offset: bigint) => `0x${(BASE + offset).toString(16).padStart(40, 'e').slice(-40)}`;

const ACCOUNT = address(11n);
const OTHER_ACCOUNT = address(12n);
const PASSKEY_ACCOUNT = address(13n);
const OWNER = address(14n);
const PUB_X = BASE.toString(16).padStart(64, '1');
const PUB_Y = BASE.toString(16).padStart(64, '2');
const NEW_X = BASE.toString(16).padStart(64, '3');
const OWN_X = BASE.toString(16).padStart(64, '4');
const ID_HASH = `0x${'d'.repeat(64)}`;
const USERS = [ACCOUNT, OTHER_ACCOUNT, PASSKEY_ACCOUNT];
const ECDSA_ROOT = `0x01${KERNEL_ECDSA_VALIDATOR.slice(2)}`;

const audit = { log: jest.fn() };
const notices = { notifySignInMethodChange: jest.fn(async () => ({ recipientCount: 1, created: 1 })) };
const chain = {
  key: [0n, 0n] as [bigint, bigint],
  root: ECDSA_ROOT,
  owner: OWNER,
  fail: false,
  accepts: true,
};
const publicClient = {
  readContract: jest.fn(async ({ functionName }: { functionName: string }) => {
    if (chain.fail) throw new Error('rpc down');
    if (functionName === 'webAuthnValidatorStorage') return chain.key;
    if (functionName === 'rootValidator') return chain.root;
    return chain.owner;
  }),
  getChainId: jest.fn(async () => 84532),
  verifyMessage: jest.fn(async (_options: { address: string; message: string; signature: string }) => chain.accepts),
};
const PROOF = `0x01${ADDED_PASSKEY_VALIDATOR.slice(2)}${'ab'.repeat(40)}`;

async function codeOf(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return (error as { getResponse?: () => { code?: string } }).getResponse?.().code ?? 'threw';
  }
  return 'no error';
}

describe('AddedPasskeyService (integration)', () => {
  const service = new AddedPasskeyService(publicClient as any, audit as any, notices as any);
  const auth = new AuthService({ sign: jest.fn() } as any, audit as any);
  const input = { pubX: PUB_X, pubY: PUB_Y, idHash: ID_HASH, issuedAt: new Date().toISOString(), signature: PROOF };

  beforeAll(async () => {
    await auth.upsertWalletIdentity({ userId: ACCOUNT, walletAddress: ACCOUNT, chainId: 84532 });
    await auth.upsertWalletIdentity({ userId: OTHER_ACCOUNT, walletAddress: OTHER_ACCOUNT, chainId: 84532 });
    await auth.upsertWalletIdentity({ userId: PASSKEY_ACCOUNT, walletAddress: PASSKEY_ACCOUNT, chainId: 84532, pubKeyX: OWN_X, pubKeyY: PUB_Y });
  });

  afterAll(async () => {
    await prisma.passkeySignInSigner.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.passkeyIdentity.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.wallet.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: USERS } } }).catch(() => {});
  });

  it('refuses an account that already has a passkey as its main key, before any passkey is made', async () => {
    expect(await service.check(ACCOUNT)).toEqual({ ok: true });
    expect(await codeOf(() => service.check(PASSKEY_ACCOUNT))).toBe('passkey_account');
    expect(publicClient.readContract).not.toHaveBeenCalled();
  });

  it('refuses malformed input and a passkey that opens its own account', async () => {
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, pubX: 'zz' }))).toBe('invalid_passkey');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, idHash: 'nope' }))).toBe('invalid_passkey');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, pubX: OWN_X }))).toBe('passkey_has_account');
  });

  it('records nothing until the chain shows that passkey on the account', async () => {
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('not_installed');
    chain.key = [BigInt(`0x${NEW_X}`), BigInt(`0x${PUB_Y}`)];
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('not_installed');
    chain.fail = true;
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('not_installed');
    chain.fail = false;
    expect(await service.lookup(PUB_X, PUB_Y)).toBeNull();
    const storageCall = publicClient.readContract.mock.calls.find(([call]) => call.functionName === 'webAuthnValidatorStorage') as any;
    expect(storageCall[0].address).toBe(ADDED_PASSKEY_VALIDATOR);
    expect(storageCall[0].args[0].toLowerCase()).toBe(ACCOUNT);
  });

  it('refuses an account whose main key is not an email signer', async () => {
    chain.key = [BigInt(`0x${PUB_X}`), BigInt(`0x${PUB_Y}`)];
    chain.root = `0x01${ADDED_PASSKEY_VALIDATOR.slice(2)}`;
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('passkey_account');
    chain.root = ECDSA_ROOT;
    chain.owner = '0x0000000000000000000000000000000000000000';
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('passkey_account');
    chain.owner = OWNER;
  });

  it('records nothing unless the new passkey itself confirmed, through the account, just now', async () => {
    // Signed by the account's main key instead of the passkey validator.
    const byMainKey = `0x01${KERNEL_ECDSA_VALIDATOR.slice(2)}${'ab'.repeat(65)}`;
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, signature: byMainKey }))).toBe('passkey_not_proven');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, signature: 'nope' }))).toBe('passkey_not_proven');
    expect(publicClient.verifyMessage).not.toHaveBeenCalled();

    const old = new Date(Date.now() - 11 * 60 * 1000).toISOString();
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, issuedAt: old }))).toBe('passkey_not_proven');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, issuedAt: 'yesterday' }))).toBe('passkey_not_proven');
    expect(publicClient.verifyMessage).not.toHaveBeenCalled();

    chain.accepts = false;
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('passkey_not_proven');
    chain.accepts = true;
    const asked = publicClient.verifyMessage.mock.calls.at(-1)![0];
    expect(asked.address.toLowerCase()).toBe(ACCOUNT);
    expect(asked.message).toBe(addedPasskeyProofMessage(ACCOUNT, input.issuedAt));
    expect(asked.message).toContain(`Account: ${ACCOUNT}`);
    expect(await service.lookup(PUB_X, PUB_Y)).toBeNull();
  });

  it('records the passkey once installed, lists it, and finds the account from its public key', async () => {
    const added = await service.add(ACCOUNT.toUpperCase().replace('0X', '0x'), { ...input, pubX: PUB_X.toUpperCase() });
    expect(Object.keys(added).sort()).toEqual(['addedAt', 'id']);
    await service.add(ACCOUNT, input);

    const methods = await auth.listSignInMethods(ACCOUNT);
    expect(methods.addedPasskeys).toEqual([{ id: added.id, addedAt: added.addedAt }]);
    expect(methods.passkeys).toEqual([]);
    expect(await service.lookup(PUB_X.toUpperCase(), PUB_Y)).toEqual({ accountAddress: ACCOUNT, chainId: 84532, ownerAddress: OWNER });
    expect(await service.lookup('nope', PUB_Y)).toBeNull();
    expect(await service.lookup(undefined, undefined)).toBeNull();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.sign_in_method_added', actorId: ACCOUNT, metadata: { method: 'passkey' } }),
    );
    expect(audit.log.mock.calls.filter(([entry]) => entry.action === 'auth.sign_in_method_added')).toHaveLength(1);
    // #2878: the person is told once, not again when the same passkey is recorded twice.
    expect(notices.notifySignInMethodChange.mock.calls).toEqual([[ACCOUNT, { method: 'passkey', change: 'added' }]]);
  });

  it('keeps one passkey to one account', async () => {
    expect(await codeOf(() => service.add(OTHER_ACCOUNT, input))).toBe('passkey_in_use');
  });

  it('replaces the row when the account installs another passkey', async () => {
    chain.key = [BigInt(`0x${NEW_X}`), BigInt(`0x${PUB_Y}`)];
    await service.add(ACCOUNT, { ...input, pubX: NEW_X });
    expect(await service.lookup(PUB_X, PUB_Y)).toBeNull();
    expect((await service.lookup(NEW_X, PUB_Y))?.accountAddress).toBe(ACCOUNT);
    expect((await auth.listSignInMethods(ACCOUNT)).addedPasskeys).toHaveLength(1);
  });

  it('forgets the passkey only once the chain shows it gone', async () => {
    expect(await codeOf(() => service.remove(ACCOUNT))).toBe('still_installed');
    chain.fail = true;
    expect(await codeOf(() => service.remove(ACCOUNT))).toBe('threw');
    chain.fail = false;
    expect((await service.lookup(NEW_X, PUB_Y))?.accountAddress).toBe(ACCOUNT);

    chain.key = [0n, 0n];
    notices.notifySignInMethodChange.mockClear();
    // A notice that cannot be sent never undoes or hides the removal.
    notices.notifySignInMethodChange.mockRejectedValueOnce(new Error('notices down'));
    expect(await service.remove(ACCOUNT)).toEqual({ removed: true });
    expect(notices.notifySignInMethodChange.mock.calls).toEqual([[ACCOUNT, { method: 'passkey', change: 'removed' }]]);
    expect(await service.lookup(NEW_X, PUB_Y)).toBeNull();
    expect(await service.remove(ACCOUNT)).toEqual({ removed: false });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.sign_in_method_removed', actorId: ACCOUNT, metadata: { method: 'passkey' } }),
    );
  });
});
