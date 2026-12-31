/**
 * Email sign-in added next to a passkey (#2877): a row is written only for the
 * caller's own account, with one of its passkeys, and only once the chain shows
 * the signer installed.
 */
import { prisma } from '../db/prisma';
import { AuthService } from '../modules/auth/auth.service';
import { EmailSignInSignerService } from '../modules/auth/email_sign_in_signer.service';

const BASE = BigInt(Date.now()) * 1000n;
const address = (offset: bigint) => `0x${(BASE + offset).toString(16).padStart(40, 'e').slice(-40)}`;

const ACCOUNT = address(1n);
const OTHER_ACCOUNT = address(2n);
const SIGNER = address(3n);
const OWN_EMAIL_ACCOUNT = address(4n);
const PUB_X = BASE.toString(16).padStart(64, 'a');
const PUB_Y = BASE.toString(16).padStart(64, 'b');
const OTHER_X = BASE.toString(16).padStart(64, 'c');
const ID_HASH = `0x${'d'.repeat(64)}`;
const USERS = [ACCOUNT, OTHER_ACCOUNT, OWN_EMAIL_ACCOUNT];

const audit = { log: jest.fn() };
const notices = { notifySignInMethodChange: jest.fn(async () => ({ recipientCount: 1, created: 1 })) };
let installedOwner = '0x0000000000000000000000000000000000000000';
const publicClient = {
  readContract: jest.fn(async () => installedOwner),
  getChainId: jest.fn(async () => 84532),
};

async function codeOf(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return (error as { getResponse?: () => { code?: string } }).getResponse?.().code;
  }
  return 'no error';
}

describe('EmailSignInSignerService (integration)', () => {
  const service = new EmailSignInSignerService(publicClient as any, audit as any, notices as any);
  const auth = new AuthService({ sign: jest.fn() } as any, audit as any);
  const input = { signerAddress: SIGNER, passkeyPubX: PUB_X, passkeyPubY: PUB_Y, passkeyIdHash: ID_HASH };

  beforeAll(async () => {
    await auth.upsertWalletIdentity({ userId: ACCOUNT, walletAddress: ACCOUNT, chainId: 84532, pubKeyX: PUB_X, pubKeyY: PUB_Y });
    await auth.upsertWalletIdentity({ userId: OTHER_ACCOUNT, walletAddress: OTHER_ACCOUNT, chainId: 84532, pubKeyX: OTHER_X, pubKeyY: PUB_Y });
  });

  afterAll(async () => {
    await prisma.emailSignInSigner.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.passkeyIdentity.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.wallet.deleteMany({ where: { userId: { in: USERS } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: USERS } } }).catch(() => {});
  });

  it('refuses malformed input and a passkey of another account', async () => {
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, signerAddress: 'nope' }))).toBe('invalid_signer');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, passkeyPubX: 'zz' }))).toBe('invalid_passkey');
    expect(await codeOf(() => service.add(ACCOUNT, { ...input, passkeyPubX: OTHER_X }))).toBe('passkey_mismatch');
  });

  it('records nothing until the chain shows the signer on the account', async () => {
    // The pre-check passes without asking the chain; recording still waits for it.
    expect(await service.check(ACCOUNT, input)).toEqual({ ok: true });
    expect(publicClient.readContract).not.toHaveBeenCalled();
    expect(await codeOf(() => service.add(ACCOUNT, input))).toBe('not_installed');
    expect(await service.lookup(SIGNER)).toBeNull();
    expect(publicClient.readContract).toHaveBeenLastCalledWith(
      expect.objectContaining({ functionName: 'ecdsaValidatorStorage' }),
    );
    expect((publicClient.readContract.mock.calls.at(-1) as any)[0].args[0].toLowerCase()).toBe(ACCOUNT);
  });

  it('records the signer once installed, lists it, and finds the account from the signer', async () => {
    installedOwner = SIGNER.toUpperCase().replace('0X', '0x');
    const added = await service.add(ACCOUNT.toUpperCase().replace('0X', '0x'), input);
    expect(Object.keys(added).sort()).toEqual(['addedAt', 'id']);
    // Adding again is not a second method.
    await service.add(ACCOUNT, input);

    const methods = await auth.listSignInMethods(ACCOUNT);
    expect(methods.emails).toEqual([{ id: added.id, addedAt: added.addedAt }]);
    expect(await service.lookup(SIGNER.toUpperCase().replace('0X', '0x'))).toEqual({
      accountAddress: ACCOUNT,
      chainId: 84532,
      passkey: { pubX: PUB_X, pubY: PUB_Y, idHash: ID_HASH },
    });
    expect(await service.lookup('not an address')).toBeNull();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.sign_in_method_added', actorId: ACCOUNT }));
    // #2878: told once, although the method was recorded twice.
    expect(notices.notifySignInMethodChange.mock.calls).toEqual([[ACCOUNT, { method: 'email', change: 'added' }]]);
  });

  it('keeps one email to one account', async () => {
    // Already a method of ACCOUNT: another account cannot record it.
    expect(
      await codeOf(() => service.add(OTHER_ACCOUNT, { ...input, passkeyPubX: OTHER_X })),
    ).toBe('email_in_use');

    // An email that already signs in to its own account cannot be added elsewhere.
    await auth.upsertWalletIdentity({ userId: OWN_EMAIL_ACCOUNT, walletAddress: OWN_EMAIL_ACCOUNT, chainId: 84532 });
    expect(
      await codeOf(() => service.add(ACCOUNT, { ...input, signerAddress: address(9n), ownAccountAddress: OWN_EMAIL_ACCOUNT })),
    ).toBe('email_has_account');
    expect(
      await codeOf(() => service.check(ACCOUNT, { ...input, signerAddress: address(9n), ownAccountAddress: OWN_EMAIL_ACCOUNT })),
    ).toBe('email_has_account');
  });

  it('forgets the email only once the chain shows it gone, so it can be replaced', async () => {
    installedOwner = SIGNER;
    expect(await codeOf(() => service.remove(ACCOUNT))).toBe('still_installed');
    // Fail closed: a chain that cannot be read leaves the method listed.
    publicClient.readContract.mockRejectedValueOnce(new Error('rpc down'));
    await expect(service.remove(ACCOUNT)).rejects.toThrow('rpc down');
    expect((await service.lookup(SIGNER))?.accountAddress).toBe(ACCOUNT);

    installedOwner = '0x0000000000000000000000000000000000000000';
    notices.notifySignInMethodChange.mockClear();
    // A notice that cannot be sent never undoes or hides the removal.
    notices.notifySignInMethodChange.mockRejectedValueOnce(new Error('notices down'));
    expect(await service.remove(ACCOUNT.toUpperCase().replace('0X', '0x'))).toEqual({ removed: true });
    expect(notices.notifySignInMethodChange.mock.calls).toEqual([[ACCOUNT, { method: 'email', change: 'removed' }]]);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.sign_in_method_removed', actorId: ACCOUNT, metadata: { method: 'email' } }),
    );
    expect(await service.lookup(SIGNER)).toBeNull();
    expect((await auth.listSignInMethods(ACCOUNT)).emails).toEqual([]);
    expect(await service.remove(ACCOUNT)).toEqual({ removed: false });

    // Replacing: another email the passkey installs is recorded as the new method.
    const NEW_SIGNER = address(10n);
    installedOwner = NEW_SIGNER;
    await service.add(ACCOUNT, { ...input, signerAddress: NEW_SIGNER });
    expect((await service.lookup(NEW_SIGNER))?.accountAddress).toBe(ACCOUNT);
    expect((await auth.listSignInMethods(ACCOUNT)).emails).toHaveLength(1);
  });
});
