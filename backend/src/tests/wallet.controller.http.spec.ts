/**
 * WalletController — E2E Test
 *
 * Tests the HTTP contract:
 *   - Guard enforcement (401 without JWT)
 *   - Role enforcement (403 without admin role on admin-only routes)
 *   - Routing
 */

import request from 'supertest';
import { ConflictException, ForbiddenException, type INestApplication, NotFoundException } from '@nestjs/common';
import { WalletController } from '../modules/identity/wallet.controller';
import { WalletService } from '../modules/identity/wallet.service';

import { writeAdminAuditEvent } from '../modules/admin_audit/admin_audit_event';
import { createControllerTestApp, authToken } from './e2e-helpers';

jest.mock('../modules/admin_audit/admin_audit_event', () => ({
  ...jest.requireActual('../modules/admin_audit/admin_audit_event'),
  writeAdminAuditEvent: jest.fn().mockResolvedValue(undefined),
}));
const mockAudit = writeAdminAuditEvent as jest.Mock;

const mockWalletService = {
  fundWallet: jest.fn().mockResolvedValue({ ok: true }),
  setBudget: jest.fn().mockResolvedValue({ ok: true }),
  setProvider: jest.fn().mockResolvedValue({ ok: true }),
  refreshWallet: jest.fn().mockResolvedValue({ ok: true }),
  configurePaymaster: jest.fn(),
  getPaymasterStatus: jest.fn().mockReturnValue({}),
  resetPaymaster: jest.fn(),
  getWallet: jest.fn().mockResolvedValue({ balanceUsd: 100 }),
  getWalletForCaller: jest.fn().mockResolvedValue({ balanceUsd: 100 }),
};

describe('WalletController (e2e)', () => {
  let app: INestApplication;
  const listenerToken = authToken('user-1', 'listener');
  const adminToken = authToken('admin-1', 'admin');

  beforeAll(async () => {
    app = await createControllerTestApp(WalletController, [
      { provide: WalletService, useValue: mockWalletService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  // ----- Guard enforcement -----

  it('POST /wallet/fund → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .send({ userId: 'u1', amountUsd: 10 })
      .expect(401);
  });

  it('POST /wallet/fund → 201 for the caller\'s own wallet', async () => {
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'user-1', amountUsd: 10 })
      .expect(201);
    expect(mockWalletService.fundWallet).toHaveBeenCalledTimes(1);
  });

  it('POST /wallet/fund → 403 when naming another user, no change made', async () => {
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'u1', amountUsd: 10 })
      .expect(403);
    expect(mockWalletService.fundWallet).not.toHaveBeenCalled();
  });

  it('POST /wallet/fund → 201 when an admin names any user', async () => {
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'u1', amountUsd: 10 })
      .expect(201);
  });

  it('records an admin changing another user\'s wallet, not their own or the owner\'s (#2380)', async () => {
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'u1', amountUsd: 10 })
      .expect(201);
    await request(app.getHttpServer())
      .post('/wallet/budget')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'u1', monthlyCapUsd: 10 })
      .expect(201);
    expect(mockAudit).toHaveBeenCalledTimes(2);
    expect(mockAudit).toHaveBeenCalledWith({ actorUserId: 'admin-1', action: 'wallet.support_changed', targetUserId: 'u1', detail: { change: 'fund' } });
    expect(mockAudit).toHaveBeenCalledWith({ actorUserId: 'admin-1', action: 'wallet.support_changed', targetUserId: 'u1', detail: { change: 'budget' } });

    mockAudit.mockClear();
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'admin-1', amountUsd: 10 })
      .expect(201);
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'user-1', amountUsd: 10 })
      .expect(201);
    await request(app.getHttpServer())
      .post('/wallet/fund')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'u1', amountUsd: 10 })
      .expect(403);
    expect(mockAudit).not.toHaveBeenCalled();
  });

  it('POST /wallet/budget → 403 when naming another user, 201 for own wallet', async () => {
    await request(app.getHttpServer())
      .post('/wallet/budget')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'u1', monthlyCapUsd: 10 })
      .expect(403);
    expect(mockWalletService.setBudget).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/wallet/budget')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: 'user-1', monthlyCapUsd: 10 })
      .expect(201);
  });

  it('GET /wallet/:userId → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .get('/wallet/user-1')
      .expect(401);
  });

  it('GET /wallet/:userId → 200 and resolves the caller from the JWT', async () => {
    const res = await request(app.getHttpServer())
      .get('/wallet/user-1')
      .set('Authorization', `Bearer ${listenerToken}`)
      .expect(200);

    expect(res.body.balanceUsd).toBe(100);
    expect(mockWalletService.getWalletForCaller).toHaveBeenCalledWith(
      { userId: 'user-1', role: 'listener' },
      'user-1',
    );
  });

  it('GET /wallet/:userId → 403 when the service refuses the id', async () => {
    mockWalletService.getWalletForCaller.mockRejectedValueOnce(new ForbiddenException('refused'));
    await request(app.getHttpServer())
      .get('/wallet/someone-else')
      .set('Authorization', `Bearer ${listenerToken}`)
      .expect(403);
  });

  it('GET /wallet/:userId → 404 when the wallet does not exist', async () => {
    mockWalletService.getWalletForCaller.mockRejectedValueOnce(new NotFoundException('missing'));
    await request(app.getHttpServer())
      .get('/wallet/missing')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('normalises an address-shaped JWT subject to lowercase', async () => {
    const checksummed = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
    await request(app.getHttpServer())
      .get(`/wallet/${checksummed}`)
      .set('Authorization', `Bearer ${authToken(checksummed)}`)
      .expect(200);
    expect(mockWalletService.getWalletForCaller).toHaveBeenCalledWith(
      { userId: checksummed.toLowerCase(), role: 'listener' },
      checksummed,
    );
  });

  // ----- Admin-only routing (role enforcement is via global RolesGuard in AppModule) -----

  it('POST /wallet/provider → 201 with admin JWT', async () => {
    await request(app.getHttpServer())
      .post('/wallet/provider')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'u1', provider: 'erc4337' })
      .expect(201);
  });

  it('POST /wallet/provider → 409 when the sign-in verified address would be replaced (#2023)', async () => {
    mockWalletService.setProvider.mockRejectedValueOnce(
      new ConflictException({
        code: 'wallet_address_verified',
        message: 'This wallet\'s address was verified at sign-in and cannot be replaced by a provider-derived address.',
      }),
    );

    const res = await request(app.getHttpServer())
      .post('/wallet/provider')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: 'u1', provider: 'local' })
      .expect(409);

    expect(res.body.code).toBe('wallet_address_verified');
  });

  // ----- The agent wallet and session keys are gone -----

  it.each([
    ['post', '/wallet/agent/enable'],
    ['post', '/wallet/agent/session-key/activate'],
    ['post', '/wallet/agent/rotate'],
    ['post', '/wallet/agent/purchase'],
    ['delete', '/wallet/agent/session-key'],
    ['get', '/wallet/agent/status'],
    ['get', '/wallet/agent/transactions'],
    ['post', '/wallet/session-key'],
    ['post', '/wallet/session-key/validate'],
  ] as const)('%s %s → 404: no route lets the server hold or use a key for a listener', async (method, path) => {
    await request(app.getHttpServer())[method](path)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(404);
  });

  // ----- Value rules (#2361): the real service rejects before touching the DB -----

  describe('amount value rules', () => {
    let rulesApp: INestApplication;

    beforeAll(async () => {
      const realWallet = new WalletService(
        { publish: jest.fn() } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      rulesApp = await createControllerTestApp(WalletController, [
        { provide: WalletService, useValue: realWallet },
      ]);
    });

    afterAll(async () => {
      await rulesApp.close();
    });

    it.each([0, -5, 10_001])('POST /wallet/fund → 400 for amountUsd %p', async (amountUsd) => {
      await request(rulesApp.getHttpServer())
        .post('/wallet/fund')
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ userId: 'user-1', amountUsd })
        .expect(400);
    });

    it.each([-1, 10_001])('POST /wallet/budget → 400 for monthlyCapUsd %p', async (monthlyCapUsd) => {
      await request(rulesApp.getHttpServer())
        .post('/wallet/budget')
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ userId: 'user-1', monthlyCapUsd })
        .expect(400);
    });

    it('answers with a clear message', async () => {
      const res = await request(rulesApp.getHttpServer())
        .post('/wallet/fund')
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ userId: 'user-1', amountUsd: -5 })
        .expect(400);
      expect(JSON.stringify(res.body)).toContain('amountUsd must be greater than 0');
    });
  });

  // ----- Admin step-up and audit (#2362) -----

  describe('admin wallet routes: audit (#2362)', () => {
    beforeEach(() => jest.clearAllMocks());

    it('records provider and paymaster changes without step-up', async () => {
      const auth = { Authorization: `Bearer ${adminToken}` };
      await request(app.getHttpServer()).post('/wallet/provider').set(auth).send({ userId: 'u1', provider: 'erc4337' }).expect(201);
      await request(app.getHttpServer()).post('/wallet/refresh').set(auth).send({ userId: 'u1' }).expect(201);
      await request(app.getHttpServer()).post('/wallet/paymaster/reset').set(auth).send({ userId: 'u1' }).expect(201);
      await request(app.getHttpServer()).post('/wallet/paymaster').set(auth).send({ sponsorMaxUsd: 5, paymasterAddress: '0xpm' }).expect(201);
      expect(mockAudit.mock.calls.map(([event]) => [event.action, event.targetUserId, event.detail])).toEqual([
        ['wallet.provider_set', 'u1', { provider: 'erc4337' }],
        ['wallet.refreshed', 'u1', undefined],
        ['wallet.paymaster_reset', 'u1', undefined],
        ['wallet.paymaster_configured', null, { sponsorMaxUsd: 5, paymasterAddress: '0xpm' }],
      ]);
    });

    it('does not record the read-only paymaster status or a refused caller', async () => {
      const auth = { Authorization: `Bearer ${adminToken}` };
      await request(app.getHttpServer()).get('/wallet/paymaster').set(auth).expect(200);
      await request(app.getHttpServer()).post('/wallet/provider').set('Authorization', `Bearer ${listenerToken}`).send({ userId: 'u1', provider: 'local' }).expect(403);
      expect(mockAudit).not.toHaveBeenCalled();
    });
  });
});
