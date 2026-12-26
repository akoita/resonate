/**
 * SponsoredAccountDirectory against real Postgres: which addresses count as a
 * Resonate account for fee sponsoring.
 */
import { randomBytes } from "node:crypto";
import { getAddress } from "viem";
import { prisma } from "../db/prisma";
import { AccountStandingService } from "../modules/accounts/account_standing.service";
import { SponsoredAccountDirectory } from "../modules/fee_sponsorship/sponsored_account_directory";

const TEST_PREFIX = `feesponsor_${Date.now()}_`;
const address = () => `0x${randomBytes(20).toString("hex")}`;

describe("SponsoredAccountDirectory (integration)", () => {
  const directory = new SponsoredAccountDirectory(new AccountStandingService());
  const addressUser = address();
  const closedUser = address();
  const suspendedUser = address();
  const operatorClosedUser = address();
  const liftedUser = address();
  const walletAddress = address();
  const closedWalletAddress = address();
  const userIds = [
    addressUser,
    closedUser,
    suspendedUser,
    operatorClosedUser,
    liftedUser,
    `${TEST_PREFIX}linked`,
    `${TEST_PREFIX}closed_linked`,
  ];

  beforeAll(async () => {
    await prisma.user.create({ data: { id: addressUser, email: `${TEST_PREFIX}a@test.resonate` } });
    await prisma.user.create({
      data: { id: closedUser, email: `${TEST_PREFIX}b@test.resonate`, closedAt: new Date() },
    });
    await prisma.user.create({
      data: { id: suspendedUser, email: `${TEST_PREFIX}e@test.resonate`, accountStatus: "suspended" },
    });
    await prisma.user.create({
      data: { id: operatorClosedUser, email: `${TEST_PREFIX}f@test.resonate`, accountStatus: "closed" },
    });
    await prisma.user.create({
      data: {
        id: liftedUser,
        email: `${TEST_PREFIX}g@test.resonate`,
        accountStatus: "suspended",
        accountStatusUntil: new Date(Date.now() - 60_000),
      },
    });
    await prisma.user.create({ data: { id: `${TEST_PREFIX}linked`, email: `${TEST_PREFIX}c@test.resonate` } });
    await prisma.wallet.create({
      data: { userId: `${TEST_PREFIX}linked`, address: getAddress(walletAddress), chainId: 84532 },
    });
    await prisma.user.create({
      data: { id: `${TEST_PREFIX}closed_linked`, email: `${TEST_PREFIX}d@test.resonate`, closedAt: new Date() },
    });
    await prisma.wallet.create({
      data: { userId: `${TEST_PREFIX}closed_linked`, address: closedWalletAddress, chainId: 84532 },
    });
  });

  afterAll(async () => {
    await prisma.wallet.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it("knows an account whose address is its user id, whatever the letter case", async () => {
    await expect(directory.isResonateAccount(addressUser)).resolves.toBe(true);
    await expect(directory.isResonateAccount(getAddress(addressUser))).resolves.toBe(true);
  });

  it("knows an address recorded as a person's wallet, stored in either letter case", async () => {
    await expect(directory.isResonateAccount(walletAddress)).resolves.toBe(true);
    await expect(directory.isResonateAccount(getAddress(walletAddress))).resolves.toBe(true);
  });

  it("does not know an address nobody signed up with", async () => {
    await expect(directory.isResonateAccount(address())).resolves.toBe(false);
  });

  it("does not know a closed account, by id or by wallet", async () => {
    await expect(directory.isResonateAccount(closedUser)).resolves.toBe(false);
    await expect(directory.isResonateAccount(closedWalletAddress)).resolves.toBe(false);
  });

  it("does not know a suspended or operator-closed account", async () => {
    await expect(directory.isResonateAccount(suspendedUser)).resolves.toBe(false);
    await expect(directory.isResonateAccount(operatorClosedUser)).resolves.toBe(false);
  });

  it("knows an account again once its suspension has run out", async () => {
    await expect(directory.isResonateAccount(liftedUser)).resolves.toBe(true);
  });
});
