/**
 * Catalog access decision → account notification — Integration Test (#2836).
 *
 * When an admin approves, declines or revokes an account's full catalog
 * access, the account gets a bell notice. Runs the real CatalogAccessService
 * and NotificationService against real Postgres.
 *
 * Run: npm run test:integration
 */

import { prisma } from "../db/prisma";
import { EventBus } from "../modules/shared/event_bus";
import { NotificationService } from "../modules/notifications/notification.service";
import { CatalogAccessService } from "../modules/catalog_access/catalog_access.service";

const P = `catnotify_${Date.now()}_`;
// A wallet-address-shaped account (unique per run): wallet ids have an inbox.
const WALLET = `0x${Date.now().toString(16).padStart(40, "b")}`.slice(0, 42);
const WALLET_USER = WALLET.toUpperCase().replace(/^0X/, "0x");
const ADMIN = `${P}admin`;
const NON_WALLET = `${P}email_user`;

describe("catalog access decision notification (integration)", () => {
  let notifications: NotificationService;
  let service: CatalogAccessService;

  beforeAll(async () => {
    for (const id of [WALLET_USER, ADMIN, NON_WALLET]) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    notifications = new NotificationService(new EventBus());
    service = new CatalogAccessService(notifications);
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { walletAddress: WALLET } });
    await prisma.catalogAccess.deleteMany({ where: { userId: { in: [WALLET_USER, NON_WALLET] } } });
    await prisma.user.deleteMany({ where: { id: { in: [WALLET_USER, ADMIN, NON_WALLET] } } });
  });

  const inbox = () =>
    prisma.notification.findMany({
      where: { walletAddress: WALLET, type: { startsWith: "catalog_access_" } },
      orderBy: { createdAt: "asc" },
      select: { type: true, title: true },
    });

  it("tells the account its access was approved, then revoked", async () => {
    await service.request(WALLET_USER, "listener");
    await service.decide(WALLET_USER, "approve", ADMIN);
    expect(await inbox()).toEqual([{ type: "catalog_access_approved", title: "Full catalog unlocked" }]);

    await service.decide(WALLET_USER, "revoke", ADMIN);
    expect((await inbox()).map((n) => n.type)).toEqual(["catalog_access_approved", "catalog_access_revoked"]);
  });

  it("skips an account whose id has no inbox, and the decision still lands", async () => {
    await service.request(NON_WALLET, "listener");
    await expect(service.decide(NON_WALLET, "approve", ADMIN)).resolves.toMatchObject({ status: "approved" });
    expect(await notifications.notifyCatalogAccessDecision(NON_WALLET, "approved")).toBeNull();
  });
});
