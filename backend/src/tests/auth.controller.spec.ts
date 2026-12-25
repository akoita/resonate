/**
 * AuthController — Unit Test
 *
 * Tests controller-specific concerns ONLY:
 *   - verify() branching logic (local dev signer, then one strict signature check)
 *   - Nonce regex extraction from message
 *   - Error wrapping → { status: "error", message }
 *   - login() role defaulting
 *   - nonce() response shaping
 *
 * Service logic (token issuance, role resolution) is NOT tested here.
 */

import { AuthController } from '../modules/auth/auth.controller';
import { restoreEnv } from './env-helpers';

// Mock viem's recoverMessageAddress — the plain-wallet path
jest.mock('viem', () => ({
  ...jest.requireActual('viem'),
  recoverMessageAddress: jest.fn().mockRejectedValue(new Error('mock: no recovery')),
}));
// The on-chain passkey-key proof has its own spec (kernel_passkey_signature.spec.ts).
jest.mock('../modules/auth/kernel_passkey_signature', () => ({
  ...jest.requireActual('../modules/auth/kernel_passkey_signature'),
  provenKernelPasskey: jest.fn().mockResolvedValue(null),
}));
// The provider-backed address check has its own spec (sign_in_email_guard.spec.ts).
jest.mock('../modules/auth/sign_in_email_guard', () => ({
  signInEmailHasAccount: jest.fn().mockResolvedValue(false),
}));
import { signInEmailHasAccount } from '../modules/auth/sign_in_email_guard';
const mockEmailHasAccount = signInEmailHasAccount as jest.Mock;
import { recoverMessageAddress } from 'viem';
import { provenKernelPasskey } from '../modules/auth/kernel_passkey_signature';
const mockRecover = recoverMessageAddress as jest.Mock;
const mockProvenKernelPasskey = provenKernelPasskey as jest.Mock;

// ---------- Mocks ----------

const mockAuthService = {
  issueToken: jest.fn().mockReturnValue({ accessToken: 'tok' }),
  issueTokenForAddress: jest.fn().mockReturnValue({ accessToken: 'tok-addr' }),
  upsertWalletIdentity: jest.fn().mockResolvedValue({ id: 'wallet-1' }),
  accountExists: jest.fn().mockResolvedValue(true),
};

const mockNonceService = {
  issue: jest.fn().mockReturnValue('nonce-123'),
  consume: jest.fn().mockReturnValue(true),
};

const mockPublicClient = {
  getChainId: jest.fn(),
  verifyMessage: jest.fn(),
  getCode: jest.fn(),
};

const mockSignupFaucet = {
  maybeFundOnSignup: jest.fn().mockResolvedValue({ status: 'skipped', reason: 'disabled' }),
};
const mockEventBus = { publish: jest.fn() };
// Every successful sign-in cancels a scheduled account closure (#1771 slice
// 3b). Mocked here; the real cancel is covered end to end in
// account_closure_door.integration.spec.ts.
const mockAccountClosure = { cancel: jest.fn().mockResolvedValue(null) };

function makeController() {
  return new AuthController(
    mockAuthService as any,
    mockNonceService as any,
    mockPublicClient as any,
    mockEventBus as any,
    mockAccountClosure as any,
    mockSignupFaucet as any,
  );
}

const body = (overrides: Record<string, any> = {}) => ({
  address: '0xSmartAccount',
  message: 'Sign in to Resonate\nNonce: nonce-123',
  signature: '0xsig' as `0x${string}`,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  // Re-apply defaults (clearAllMocks strips mockReturnValue)
  mockAuthService.issueToken.mockReturnValue({ accessToken: 'tok' });
  mockAuthService.issueTokenForAddress.mockReturnValue({ accessToken: 'tok-addr' });
  mockAuthService.upsertWalletIdentity.mockResolvedValue({ id: 'wallet-1' });
  mockAuthService.accountExists.mockResolvedValue(true);
  mockNonceService.issue.mockResolvedValue('nonce-123');
  mockNonceService.consume.mockResolvedValue(true);
  mockSignupFaucet.maybeFundOnSignup.mockResolvedValue({ status: 'skipped', reason: 'disabled' });
  mockAccountClosure.cancel.mockResolvedValue(null);
  // The account's own check (ERC-6492/ERC-1271) says yes unless a test says otherwise.
  mockPublicClient.verifyMessage.mockResolvedValue(true);
  mockRecover.mockRejectedValue(new Error('mock: no recovery'));
  mockProvenKernelPasskey.mockResolvedValue(null);
});

// ====================================================================

describe('AuthController', () => {
  // ----- login() -----
  describe('login()', () => {
    let originalAuthDevLoginEnabled: string | undefined;

    beforeEach(() => {
      originalAuthDevLoginEnabled = process.env.AUTH_DEV_LOGIN_ENABLED;
      delete process.env.AUTH_DEV_LOGIN_ENABLED;
    });

    afterEach(() => {
      restoreEnv('AUTH_DEV_LOGIN_ENABLED', originalAuthDevLoginEnabled);
    });

    it('rejects when AUTH_DEV_LOGIN_ENABLED is not "true"', () => {
      const ctrl = makeController();

      expect(() => ctrl.login({ userId: 'u1' })).toThrow('auth/login is disabled');
      expect(mockAuthService.issueToken).not.toHaveBeenCalled();
    });

    it('defaults role to "listener" when omitted', () => {
      process.env.AUTH_DEV_LOGIN_ENABLED = 'true';
      const ctrl = makeController();
      ctrl.login({ userId: 'u1' });
      expect(mockAuthService.issueToken).toHaveBeenCalledWith('u1', 'listener');
    });

    it('passes explicit role through', () => {
      process.env.AUTH_DEV_LOGIN_ENABLED = 'true';
      const ctrl = makeController();
      ctrl.login({ userId: 'u1', role: 'artist' });
      expect(mockAuthService.issueToken).toHaveBeenCalledWith('u1', 'artist');
    });
  });

  // ----- nonce() -----
  describe('nonce()', () => {
    it('wraps nonceService.issue in { nonce } object', async () => {
      const ctrl = makeController();
      const result = await ctrl.nonce({ address: '0xABC' });
      expect(result).toEqual({ nonce: 'nonce-123' });
      expect(mockNonceService.issue).toHaveBeenCalledWith('0xABC');
    });
  });

  // ----- verify() — controller branching logic -----
  describe('verify()', () => {
    // Path 1: Local dev EOA signer (chainId 31337 + signerAddress)
    it('local dev EOA: verifies signer then issues token for smart account address', async () => {
      mockPublicClient.getChainId.mockResolvedValue(31337);
      mockPublicClient.verifyMessage.mockResolvedValue(true);
      const ctrl = makeController();

      const result = await ctrl.verify(body({ signerAddress: '0xEOA' }));

      // Verifies with signerAddress, not smart account address
      expect(mockPublicClient.verifyMessage).toHaveBeenCalledWith(
        expect.objectContaining({ address: '0xEOA' }),
      );
      // Issues token for the smart account address
      expect(mockAuthService.issueTokenForAddress).toHaveBeenCalledWith(
        '0xSmartAccount',
        'listener',
      );
      expect(result).toEqual({ accessToken: 'tok-addr' });
    });

    it('local dev EOA: returns invalid_signature when verifyMessage fails', async () => {
      mockPublicClient.getChainId.mockResolvedValue(31337);
      mockPublicClient.verifyMessage.mockResolvedValue(false);
      const ctrl = makeController();

      const result = await ctrl.verify(body({ signerAddress: '0xEOA' }));

      expect(result).toEqual({ status: 'invalid_signature' });
      expect(mockAuthService.issueTokenForAddress).not.toHaveBeenCalled();
    });

    it('local dev EOA: returns invalid_nonce when nonce does not match', async () => {
      mockPublicClient.getChainId.mockResolvedValue(31337);
      mockPublicClient.verifyMessage.mockResolvedValue(true);
      mockNonceService.consume.mockResolvedValue(false);
      const ctrl = makeController();

      const result = await ctrl.verify(body({ signerAddress: '0xEOA' }));

      expect(result).toEqual({ status: 'invalid_nonce' });
    });

    // Smart account, deployed or not: the account's own check decides.
    it('smart account: issues a token only after ERC-6492/ERC-1271 accepts the signature', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(mockPublicClient.verifyMessage).toHaveBeenCalledWith(
        expect.objectContaining({ address: '0xSmartAccount', signature: '0xsig' }),
      );
      expect(mockNonceService.consume).toHaveBeenCalledWith('0xSmartAccount', 'nonce-123');
      expect(mockAuthService.issueTokenForAddress).toHaveBeenCalledWith('0xsmartaccount', 'listener');
      expect(result).toEqual({ accessToken: 'tok-addr' });
    });

    it('refuses a signature that proves nothing, with a valid nonce', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockPublicClient.verifyMessage.mockResolvedValue(false);
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(result).toEqual({ status: 'invalid_signature' });
      expect(mockNonceService.consume).toHaveBeenCalledWith('0xSmartAccount', 'nonce-123');
      expect(mockAuthService.upsertWalletIdentity).not.toHaveBeenCalled();
      expect(mockAuthService.issueTokenForAddress).not.toHaveBeenCalled();
    });

    it('refuses when the account check reverts', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockPublicClient.verifyMessage.mockRejectedValue(new Error('execution reverted'));
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(result).toEqual({ status: 'invalid_signature' });
      expect(mockAuthService.issueTokenForAddress).not.toHaveBeenCalled();
    });

    it('plain wallet: a signature recovering to the claimed address is enough', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockRecover.mockResolvedValue('0xSmartAccount');
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(mockPublicClient.verifyMessage).not.toHaveBeenCalled();
      expect(result).toEqual({ accessToken: 'tok-addr' });
    });

    it('a signature by another key signs in that key, and records only that key as the wallet', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockPublicClient.verifyMessage.mockResolvedValue(false);
      mockRecover.mockResolvedValue('0xOtherSigner');
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(mockAuthService.upsertWalletIdentity).toHaveBeenCalledWith(
        expect.objectContaining({ userId: '0xothersigner', walletAddress: '0xothersigner' }),
      );
      expect(mockAuthService.issueTokenForAddress).toHaveBeenCalledWith('0xothersigner', 'listener');
      expect(result).toEqual({ accessToken: 'tok-addr', address: '0xothersigner' });
    });

    it('ignores a passkey public key the chain does not prove, even when the account check says yes', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      await ctrl.verify(body({ pubKeyX: 'a'.repeat(64), pubKeyY: 'b'.repeat(64) }));

      expect(mockProvenKernelPasskey).toHaveBeenCalledWith(mockPublicClient, {
        address: '0xSmartAccount',
        message: 'Sign in to Resonate\nNonce: nonce-123',
        signature: '0xsig',
      });
      expect(mockAuthService.upsertWalletIdentity).toHaveBeenCalledWith(
        expect.objectContaining({ pubKeyX: undefined, pubKeyY: undefined }),
      );
    });

    it('ignores a passkey public key other than the one the chain proves for this address', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockProvenKernelPasskey.mockResolvedValue({ x: 'c'.repeat(64), y: 'd'.repeat(64) });
      const ctrl = makeController();

      await ctrl.verify(body({ pubKeyX: 'a'.repeat(64), pubKeyY: 'b'.repeat(64) }));

      expect(mockAuthService.upsertWalletIdentity).toHaveBeenCalledWith(
        expect.objectContaining({ pubKeyX: undefined, pubKeyY: undefined }),
      );
    });

    it('does not look for a passkey key when the request sends none', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      await ctrl.verify(body());

      expect(mockProvenKernelPasskey).not.toHaveBeenCalled();
    });

    // An email or Google sign-up arrives as a plain sign-in: only the server
    // knows the account is new.
    it.each([[true, false], [false, true]])('tells the faucet whether the sign-in created the account (existed: %s)', async (existed, newAccount) => {
      mockPublicClient.getChainId.mockResolvedValue(84532);
      mockAuthService.accountExists.mockResolvedValue(existed);

      await makeController().verify(body({ authMode: 'login', chainId: 84532 }));

      expect(mockSignupFaucet.maybeFundOnSignup).toHaveBeenCalledWith(
        expect.objectContaining({ authMode: 'login', newAccount }),
      );
    });

    it('signup on the active chain invokes the signup faucet after successful auth', async () => {
      mockPublicClient.getChainId.mockResolvedValue(11155111);
      mockSignupFaucet.maybeFundOnSignup.mockResolvedValueOnce({
        status: 'sent',
        txHash: '0xtx',
        chainId: 11155111,
        amountEth: '0.1',
      });
      const ctrl = makeController();

      const result = await ctrl.verify(body({
        authMode: 'register',
        chainId: 11155111,
      }));

      expect(mockSignupFaucet.maybeFundOnSignup).toHaveBeenCalledWith({
        authMode: 'register',
        newAccount: false,
        requestedChainId: 11155111,
        verifiedChainId: 11155111,
        userId: '0xsmartaccount',
        walletAddress: '0xSmartAccount',
      });
      expect(result).toEqual({
        accessToken: 'tok-addr',
        signupFaucet: {
          status: 'sent',
          txHash: '0xtx',
          chainId: 11155111,
          amountEth: '0.1',
        },
      });
    });

    it('issues token for canonical passkey owner returned by wallet identity upsert', async () => {
      mockPublicClient.getChainId.mockResolvedValue(11155111);
      mockAuthService.upsertWalletIdentity.mockResolvedValueOnce({
        id: 'wallet-1',
        userId: '0xoriginalowner',
      });
      mockProvenKernelPasskey.mockResolvedValue({ x: 'a'.repeat(64), y: 'b'.repeat(64) });
      const ctrl = makeController();

      const result = await ctrl.verify(body({
        authMode: 'register',
        chainId: 11155111,
        pubKeyX: 'A'.repeat(64),
        pubKeyY: 'B'.repeat(64),
      }));

      expect(mockAuthService.upsertWalletIdentity).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: '0xsmartaccount',
          walletAddress: '0xSmartAccount',
          pubKeyX: 'a'.repeat(64),
          pubKeyY: 'b'.repeat(64),
        }),
      );
      expect(mockAuthService.issueTokenForAddress).toHaveBeenCalledWith(
        '0xoriginalowner',
        'listener',
      );
      expect(mockSignupFaucet.maybeFundOnSignup).toHaveBeenCalledWith(
        expect.objectContaining({ userId: '0xoriginalowner' }),
      );
      expect(result).toEqual({ accessToken: 'tok-addr', address: '0xoriginalowner' });
    });

    it('signup faucet errors do not block token issuance', async () => {
      mockPublicClient.getChainId.mockResolvedValue(11155111);
      mockSignupFaucet.maybeFundOnSignup.mockRejectedValue(new Error('faucet down'));
      const ctrl = makeController();

      const result = await ctrl.verify(body({
        authMode: 'register',
        chainId: 11155111,
      }));

      expect(result).toEqual({ accessToken: 'tok-addr' });
    });

    it('returns invalid_nonce on mismatch, before checking the signature', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      mockNonceService.consume.mockResolvedValue(false);
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(result).toEqual({ status: 'invalid_nonce' });
    });

    // ----- Nonce regex extraction -----
    it('extracts nonce from message using regex', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      await ctrl.verify(body({ message: 'Hello\nNonce: my-custom-nonce-42' }));

      expect(mockNonceService.consume).toHaveBeenCalledWith('0xSmartAccount', 'my-custom-nonce-42');
    });

    it('extracts empty string when message has no Nonce line', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      await ctrl.verify(body({ message: 'No nonce here' }));

      expect(mockNonceService.consume).toHaveBeenCalledWith('0xSmartAccount', '');
    });

    // ----- Error wrapping -----
    it('catches exceptions and returns { status: "error", message }', async () => {
      mockPublicClient.getChainId.mockRejectedValue(new Error('RPC down'));
      const ctrl = makeController();

      const result = await ctrl.verify(body());

      expect(result).toEqual({ status: 'error', message: 'RPC down' });
    });

    // ----- Role passthrough -----
    it('passes explicit role to issueTokenForAddress', async () => {
      mockPublicClient.getChainId.mockResolvedValue(1);
      const ctrl = makeController();

      await ctrl.verify(body({ role: 'artist' }));

      expect(mockAuthService.issueTokenForAddress).toHaveBeenCalledWith(
        expect.any(String),
        'artist',
      );
    });
  });
});

// #2662: invitation-only registration at the sign-in door.
describe('verify() in invitation mode', () => {
  const invitations = {
    mode: jest.fn(),
    reserve: jest.fn(),
    complete: jest.fn(),
    release: jest.fn(),
  };
  const accountExists = jest.fn();

  function makeGatedController() {
    (mockAuthService as any).accountExists = accountExists;
    return new AuthController(
      mockAuthService as any,
      mockNonceService as any,
      mockPublicClient as any,
      mockEventBus as any,
      mockAccountClosure as any,
      mockSignupFaucet as any,
      undefined,
      invitations as any,
    );
  }

  beforeEach(() => {
    mockPublicClient.getChainId.mockResolvedValue(1);
    invitations.mode.mockReturnValue('invite');
    invitations.reserve.mockResolvedValue({ invitationId: 'inv-1', role: 'listener' });
    invitations.complete.mockResolvedValue(undefined);
    invitations.release.mockResolvedValue(undefined);
    accountExists.mockResolvedValue(false);
  });

  it('refuses a new passkey with no code and creates no account', async () => {
    const result = await makeGatedController().verify(body());
    expect(result).toEqual({ status: 'invite_required' });
    expect(mockAuthService.upsertWalletIdentity).not.toHaveBeenCalled();
    expect(mockAuthService.issueTokenForAddress).not.toHaveBeenCalled();
  });

  it('refuses a second account for an address the provider says already has one, before spending a code (#2876)', async () => {
    const proof = { authorization: 'Bearer x', stamp: 'stamp-value-0123456', timestamp: '1796000000000' };
    mockEmailHasAccount.mockResolvedValueOnce(true);
    const result = await makeGatedController().verify(body({ inviteCode: 'ABCD-EFGH-JKMN', signInEmailProof: proof }));
    expect(result).toEqual({ status: 'email_has_account' });
    expect(mockEmailHasAccount).toHaveBeenCalledWith(proof);
    expect(invitations.reserve).not.toHaveBeenCalled();
    expect(mockAuthService.upsertWalletIdentity).not.toHaveBeenCalled();
  });

  it('never asks the provider about an account that already exists (#2876)', async () => {
    accountExists.mockResolvedValue(true);
    mockEmailHasAccount.mockClear();
    const proof = { authorization: 'Bearer x', stamp: 'stamp-value-0123456', timestamp: '1796000000000' };
    const result = await makeGatedController().verify(body({ signInEmailProof: proof }));
    expect(result).toEqual(expect.objectContaining({ accessToken: 'tok-addr' }));
    expect(mockEmailHasAccount).not.toHaveBeenCalled();
  });

  it('refuses a new passkey whose code cannot be used', async () => {
    const { InvitationRefusedError } = jest.requireActual('../modules/invitations/invitations.service');
    invitations.reserve.mockRejectedValue(new InvitationRefusedError('expired'));
    const result = await makeGatedController().verify(body({ inviteCode: 'ABCD-EFGH-JKMN' }));
    expect(result).toEqual({ status: 'invite_expired' });
    expect(mockAuthService.upsertWalletIdentity).not.toHaveBeenCalled();
  });

  it('creates the account with a valid code and ties the code to it', async () => {
    const result = await makeGatedController().verify(body({ inviteCode: 'ABCD-EFGH-JKMN' }));
    expect(result).toEqual({ accessToken: 'tok-addr' });
    expect(invitations.reserve).toHaveBeenCalledWith('ABCD-EFGH-JKMN', expect.any(Date), { newAccount: true });
    expect(invitations.complete).toHaveBeenCalledWith({ invitationId: 'inv-1', role: 'listener' }, '0xsmartaccount');
  });

  it('gives the use back when the account cannot be created', async () => {
    mockAuthService.upsertWalletIdentity.mockRejectedValueOnce(new Error('db down'));
    const result = await makeGatedController().verify(body({ inviteCode: 'ABCD-EFGH-JKMN' }));
    expect(result).toEqual({ status: 'error', message: 'db down' });
    expect(mockAuthService.issueTokenForAddress).not.toHaveBeenCalled();
    expect(invitations.release).toHaveBeenCalledWith({ invitationId: 'inv-1', role: 'listener' });
  });

  it('lets an existing account sign in without a code', async () => {
    accountExists.mockResolvedValue(true);
    const result = await makeGatedController().verify(body());
    expect(result).toEqual({ accessToken: 'tok-addr' });
    expect(invitations.reserve).not.toHaveBeenCalled();
  });

  it('does not ask for a code in open mode', async () => {
    invitations.mode.mockReturnValue('open');
    const result = await makeGatedController().verify(body());
    expect(result).toEqual({ accessToken: 'tok-addr' });
    expect(invitations.reserve).not.toHaveBeenCalled();
  });
});
