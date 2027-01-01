/**
 * The address a person signed in with becomes their notice address (#2876),
 * against real Postgres: it only fills an empty slot, starts with optional
 * categories off, and never takes an address another account confirmed.
 */
import { prisma } from "../db/prisma";
import { AuditService } from "../modules/audit/audit.service";
import { ContactEmailService } from "../modules/email/contact_email.service";
import { EmailConfig } from "../modules/email/email_config";
import { LogEmailTransport } from "../modules/email/email_transport";
import { NoticeService } from "../modules/notifications/notice.service";
import { isEmailRequiredCategory, NOTICE_CATEGORIES } from "../modules/notifications/notice_validation";
import { EventBus } from "../modules/shared/event_bus";
import { ensureConfirmedAddressIndex } from "./contact_email_index";

const TEST_PREFIX = `email_from_sign_in_${Date.now()}_`;
const name = (n: string) => `${TEST_PREFIX}${n}`;
const addressOf = (n: string) => `${TEST_PREFIX}${n}@mail.example`;
const USERS = ["fresh", "pending_same", "pending_other", "confirmed", "disabled", "holder", "late", "erased", "removed", "removed_early"].map(name);

const config = new EmailConfig({
  NODE_ENV: "test",
  FRONTEND_URL: "https://app.example.test",
  PUBLIC_API_URL: "https://api.example.test",
  EMAIL_LINK_SIGNING_SECRET: "integration-signing-secret",
});
const notices = new NoticeService(new EventBus(), new AuditService());
const contacts = new ContactEmailService(config, new LogEmailTransport(), notices);
let clockMs = Date.parse("2031-01-01T00:00:00Z");
contacts.clock = () => new Date((clockMs += 25 * 3_600_000));

const row = (n: string) => prisma.contactEmail.findUnique({ where: { userId: name(n) } });

describe("notice address from sign-in (integration)", () => {
  beforeAll(async () => {
    await ensureConfirmedAddressIndex();
    for (const id of USERS) {
      await prisma.user.create({
        data: { id, email: `${id}@test.resonate`, ...(id === name("erased") ? { erasedAt: new Date() } : {}) },
      });
    }
  });

  afterAll(async () => {
    await prisma.notice.deleteMany({ where: { recipientUserId: { startsWith: TEST_PREFIX } } });
    await prisma.contactEmail.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.user.deleteMany({ where: { id: { in: USERS } } });
  });

  it("saves the address as confirmed, with only the required categories on", async () => {
    await expect(contacts.confirmFromSignIn(name("fresh"), ` ${addressOf("Fresh")} `)).resolves.toBe("saved");
    const saved = await row("fresh");
    expect(saved).toMatchObject({
      address: addressOf("Fresh"),
      addressNormalized: addressOf("fresh").toLowerCase(),
      status: "confirmed",
      confirmTokenHash: null,
    });
    expect(saved?.confirmedAt).toBeInstanceOf(Date);
    expect([...saved!.emailOptOuts].sort()).toEqual(NOTICE_CATEGORIES.filter((c) => !isEmailRequiredCategory(c)).sort());
    const state = await contacts.getState(name("fresh"));
    expect(state.categories.filter((c) => c.enabled).every((c) => c.required)).toBe(true);
    // A second sign-in changes nothing.
    await expect(contacts.confirmFromSignIn(name("fresh"), addressOf("fresh"))).resolves.toBe("kept");
  });

  it("keeps a removed address removed until the person sets one again", async () => {
    await expect(contacts.confirmFromSignIn(name("removed"), addressOf("removed"))).resolves.toBe("saved");
    await contacts.remove(name("removed"));
    await expect(contacts.confirmFromSignIn(name("removed"), addressOf("removed"))).resolves.toBe("kept");
    expect(await row("removed")).toBeNull();
    // Setting an address again is the person's own choice, and ends it.
    await contacts.setAddress(name("removed"), addressOf("removed"));
    await expect(contacts.confirmFromSignIn(name("removed"), addressOf("removed"))).resolves.toBe("saved");
    // Nothing to remove is not a choice: the first sign-in still saves the address.
    await contacts.remove(name("removed_early"));
    await expect(contacts.confirmFromSignIn(name("removed_early"), addressOf("removed_early"))).resolves.toBe("saved");
  });

  it("confirms a pending row for the same address and keeps the person's choices", async () => {
    await contacts.setAddress(name("pending_same"), addressOf("pending_same"));
    await contacts.setPreferences(name("pending_same"), []);
    await expect(contacts.confirmFromSignIn(name("pending_same"), addressOf("PENDING_same"))).resolves.toBe("saved");
    expect(await row("pending_same")).toMatchObject({ status: "confirmed", confirmTokenHash: null, emailOptOuts: [] });
  });

  it("leaves a different pending address, a confirmed one and a disabled one alone", async () => {
    await contacts.setAddress(name("pending_other"), addressOf("typed"));
    await expect(contacts.confirmFromSignIn(name("pending_other"), addressOf("signed_in"))).resolves.toBe("kept");
    expect(await row("pending_other")).toMatchObject({ address: addressOf("typed"), status: "pending" });

    await contacts.confirmFromSignIn(name("confirmed"), addressOf("first"));
    await expect(contacts.confirmFromSignIn(name("confirmed"), addressOf("second"))).resolves.toBe("kept");
    expect(await row("confirmed")).toMatchObject({ address: addressOf("first"), status: "confirmed" });

    await contacts.confirmFromSignIn(name("disabled"), addressOf("bounced"));
    await contacts.disableAddresses({ addressNormalized: addressOf("bounced").toLowerCase() }, "hard_bounce");
    await expect(contacts.confirmFromSignIn(name("disabled"), addressOf("bounced"))).resolves.toBe("kept");
    expect(await row("disabled")).toMatchObject({ status: "disabled" });
  });

  it("never takes an address another account has confirmed", async () => {
    await contacts.confirmFromSignIn(name("holder"), addressOf("shared"));
    await expect(contacts.confirmFromSignIn(name("late"), addressOf("SHARED"))).resolves.toBe("in_use");
    expect(await row("late")).toBeNull();
  });

  it("refuses an erased or unknown account", async () => {
    await expect(contacts.confirmFromSignIn(name("erased"), addressOf("erased"))).rejects.toMatchObject({ status: 404 });
    await expect(contacts.confirmFromSignIn(name("nobody"), addressOf("nobody"))).rejects.toMatchObject({ status: 404 });
  });
});
