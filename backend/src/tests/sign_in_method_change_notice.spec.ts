import { EMAIL_REQUIRED_NOTICE_CATEGORIES, NOTICE_BODY_MAX, NOTICE_TITLE_MAX, parseTargetedNoticeInput } from '../modules/notifications/notice_validation';
import { SIGN_IN_METHODS_PATH, signInMethodChangeCopy } from '../modules/notifications/notice.service';

jest.mock('../db/prisma', () => ({ prisma: {} }));

describe('sign-in method change notice (#2878)', () => {
  const changes = [
    { method: 'email', change: 'added' },
    { method: 'passkey', change: 'added' },
    { method: 'passkey', change: 'removed' },
    { method: 'email', change: 'removed' },
  ] as const;

  it.each(changes)('is a valid notice that is always emailed: $method $change', (change) => {
    const copy = signInMethodChangeCopy(change);
    expect(EMAIL_REQUIRED_NOTICE_CATEGORIES).toContain(copy.category);
    expect(copy.title.length).toBeLessThanOrEqual(NOTICE_TITLE_MAX);
    expect(copy.body.length).toBeLessThanOrEqual(NOTICE_BODY_MAX);
    expect(copy.link).toBe(SIGN_IN_METHODS_PATH);
    expect(() => parseTargetedNoticeInput({ userIds: ['u1'], ...copy })).not.toThrow();
  });

  it('says what changed, and what to do when the person did not do it', () => {
    const added = signInMethodChangeCopy({ method: 'passkey', change: 'added' });
    expect(added.title).toBe('A passkey was added to your account');
    expect(added.body).toContain('can now sign in');
    expect(added.body).toContain('If you did not');
    const removed = signInMethodChangeCopy({ method: 'passkey', change: 'removed' });
    expect(removed.title).toBe('A passkey was removed from your account');
    expect(removed.body).toContain('no longer signs in');
    expect(signInMethodChangeCopy({ method: 'email', change: 'added' }).title).toBe('Email sign-in was added to your account');
  });

  it('carries nothing about the key, the address or the device', () => {
    for (const change of changes) {
      const { title, body } = signInMethodChangeCopy(change);
      expect(`${title} ${body}`).not.toMatch(/0x[0-9a-f]{6,}|@/i);
    }
  });
});
