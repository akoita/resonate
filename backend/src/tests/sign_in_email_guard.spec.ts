/**
 * #2876: one email, one account for sign-ups through the sign-in provider.
 */
import { signInEmailHasAccount } from '../modules/auth/sign_in_email_guard';

const CONFIG = { projectId: '00000000-0000-4000-8000-000000000000', origin: 'https://app.example.test' };
const PROOF = { authorization: 'Bearer token', stamp: 'stamp-value-0123456', timestamp: '1796000000000' };

describe('signInEmailHasAccount', () => {
  it('asks the provider for the address and looks it up, normalized', async () => {
    const emailOf = jest.fn().mockResolvedValue({ ok: true, email: ' Ada@Example.COM ' });
    const holder = jest.fn().mockResolvedValue(true);
    await expect(signInEmailHasAccount(PROOF, { config: CONFIG, emailOf, holder })).resolves.toBe(true);
    expect(emailOf).toHaveBeenCalledWith(CONFIG, PROOF);
    expect(holder).toHaveBeenCalledWith('ada@example.com');
  });

  it('lets sign-up go on when the address is free', async () => {
    const emailOf = jest.fn().mockResolvedValue({ ok: true, email: 'new@example.com' });
    await expect(signInEmailHasAccount(PROOF, { config: CONFIG, emailOf, holder: jest.fn().mockResolvedValue(false) })).resolves.toBe(false);
  });

  it('never blocks without a proof, a provider setup or a provider answer', async () => {
    const holder = jest.fn().mockResolvedValue(true);
    const emailOf = jest.fn().mockResolvedValue({ ok: false, reason: 'unreachable' });
    await expect(signInEmailHasAccount(undefined, { config: CONFIG, emailOf, holder })).resolves.toBe(false);
    await expect(signInEmailHasAccount(PROOF, { config: null, emailOf, holder })).resolves.toBe(false);
    await expect(signInEmailHasAccount(PROOF, { config: CONFIG, emailOf, holder })).resolves.toBe(false);
    expect(holder).not.toHaveBeenCalled();
  });
});
