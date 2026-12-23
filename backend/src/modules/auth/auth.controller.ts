import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Inject,
  Optional,
  Post,
  forwardRef,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { seconds } from "../shared/rate_limits";
import { type PublicClient } from "viem";
import { AuthService } from "./auth.service";
import { AuthNonceService } from "./auth_nonce.service";
import { SignupFaucetService, type AuthMode, type SignupFaucetSent } from "./signup_faucet.service";
import { AuthNonceDto, AuthVerifyDto } from "./auth.dto";
import { EventBus } from "../shared/event_bus";
import { AccountClosureService } from "../privacy/account_closure.service";
import { writeStructuredLog } from "../shared/structured_logging";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import { UserActivityService } from "../accounts/user_activity.service";
import { provenSignInAddress } from "./wallet_signature_check";
import { provenKernelPasskey } from "./kernel_passkey_signature";
import { signInEmailHasAccount } from "./sign_in_email_guard";
import {
  InvitationRefusedError,
  InvitationsService,
  type InvitationReservation,
} from "../invitations/invitations.service";

// Sign-in must always work for a restricted account (#2147).
@AllowWhileSuspended()
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly nonceService: AuthNonceService,
    @Inject("PUBLIC_CLIENT") private readonly publicClient: PublicClient,
    private readonly eventBus: EventBus,
    @Inject(forwardRef(() => AccountClosureService))
    private readonly accountClosureService: AccountClosureService,
    @Optional() private readonly signupFaucetService?: SignupFaucetService,
    @Optional() private readonly userActivity?: UserActivityService,
    @Optional() private readonly invitations?: InvitationsService,
  ) { }

  @Post("login")
  // Dev-only shortcut: the handler 403s unless AUTH_DEV_LOGIN_ENABLED is
  // set, so this limit binds only where the flag is on — local work and the
  // E2E suite, which signs in once per spec from a single address.
  @Throttle({ default: { limit: 60, ttl: seconds(60) } })
  login(@Body() body: { userId: string; role?: string }) {
    if (process.env.AUTH_DEV_LOGIN_ENABLED !== "true") {
      throw new ForbiddenException("auth/login is disabled");
    }
    // Checked here rather than by a DTO so a disabled route answers 403 to
    // every caller, whatever the body (#2197).
    if (typeof body?.userId !== "string" || (body.role !== undefined && typeof body.role !== "string")) {
      throw new BadRequestException("userId must be a string and role, when sent, a string");
    }

    return this.authService.issueToken(body.userId, body.role ?? "listener");
  }

  @Post("nonce")
  @Throttle({ default: { limit: 20, ttl: seconds(60) } })
  async nonce(@Body() body: AuthNonceDto) {
    return { nonce: await this.nonceService.issue(body.address) };
  }

  @Post("verify")
  @Throttle({ default: { limit: 10, ttl: seconds(60) } })
  async verify(
    @Body() body: AuthVerifyDto,
  ) {
    try {
      const chainId = await this.publicClient.getChainId();
      console.log(`[Auth] Verifying signature for ${body.address} on chain ${chainId}`);
      console.log(`[Auth] Signature length: ${body.signature.length}`);

      // Local dev with mock EOA signer: verify EOA signature, then issue token for smart account address
      if (chainId === 31337 && body.signerAddress) {
        const ok = await this.publicClient.verifyMessage({
          address: body.signerAddress as `0x${string}`,
          message: body.message,
          signature: body.signature,
        });
        if (!ok) {
          console.warn(`[Auth] EOA signature verification failed for ${body.signerAddress}`);
          return { status: "invalid_signature" };
        }
        const nonceMatch = nonceFromMessage(body.message);
        if (!(await this.nonceService.consume(body.address, nonceMatch))) {
          console.warn(`[Auth] Nonce mismatch for ${body.address}`);
          return { status: "invalid_nonce" };
        }
        return this.issueTokenAndMaybeFundSignup({
          userId: body.address,
          walletAddress: body.address,
          role: body.role,
          authMode: body.authMode,
          inviteCode: body.inviteCode,
          requestedChainId: body.chainId,
          verifiedChainId: chainId,
          pubKeyX: body.pubKeyX,
          pubKeyY: body.pubKeyY,
        });
      }

      // Spend the nonce before the answer is known, so one challenge can be
      // tried exactly once.
      const nonceMatch = nonceFromMessage(body.message);
      if (!(await this.nonceService.consume(body.address, nonceMatch))) {
        console.warn(`[Auth] Nonce mismatch for ${body.address}`);
        return { status: "invalid_nonce" };
      }

      const issuedAddress = await provenSignInAddress(this.publicClient, {
        address: body.address as `0x${string}`,
        message: body.message,
        signature: body.signature,
      });
      if (!issuedAddress) {
        writeStructuredLog({
          level: "warn",
          event: "auth.sign_in.signature_refused",
          message: "Sign-in signature did not prove the claimed address",
          chainId,
        });
        return { status: "invalid_signature" };
      }

      // A passkey public key links this sign-in to an existing account, so it
      // counts only when the chain proves it is the key that controls this
      // address and that it signed this very message.
      const passkeyKey =
        issuedAddress === body.address.toLowerCase() && body.pubKeyX && body.pubKeyY
          ? await provenKernelPasskey(this.publicClient, {
              address: body.address as `0x${string}`,
              message: body.message,
              signature: body.signature,
            })
          : null;
      const passkeyProven =
        passkeyKey !== null &&
        passkeyKey.x === body.pubKeyX?.trim().toLowerCase() &&
        passkeyKey.y === body.pubKeyY?.trim().toLowerCase();

      // Only the proven address is recorded as this account's wallet: a
      // signature that recovered to another key proves that key, not the
      // address the request claimed.
      const provenWallet = issuedAddress === body.address.toLowerCase() ? body.address : issuedAddress;
      const result = await this.issueTokenAndMaybeFundSignup({
        userId: issuedAddress,
        walletAddress: provenWallet,
        role: body.role,
        authMode: body.authMode,
        inviteCode: body.inviteCode,
        requestedChainId: body.chainId,
        verifiedChainId: chainId,
        pubKeyX: passkeyProven ? passkeyKey.x : undefined,
        pubKeyY: passkeyProven ? passkeyKey.y : undefined,
        signInEmailProof: body.signInEmailProof,
      });
      return issuedAddress !== body.address.toLowerCase() && !("address" in result)
        ? { ...result, address: issuedAddress }
        : result;
    } catch (err) {
      console.error(`[Auth] Error during verification:`, err);
      return { status: "error", message: (err as Error).message };
    }
  }

  /**
   * Every successful sign-in cancels a pending account closure.
   *
   * This is the load-bearing half of #1771 slice 3b, not a convenience. There
   * is no email channel in this backend yet (#1777), so nothing can tell a
   * person "someone asked to delete your account". Signing in is therefore the
   * *only* way a real owner can discover and stop an erasure that a stolen
   * token scheduled, and it is why the closure window is thirty days: an
   * attacker has to keep the owner out of their account for a month rather than
   * a minute.
   *
   * Awaited rather than published as an event, because a cancel that is
   * dispatched and then dropped is an account erased after its owner tried to
   * save it, and nothing afterwards would say so.
   *
   * A failure is logged at `error` and swallowed: locking somebody out of their
   * account because the cancel failed would be worse than a cancel they can
   * retry simply by signing in again — and being locked out is the exact
   * condition that lets the erasure run.
   */
  private async cancelScheduledClosureOnSignIn(userId: string) {
    try {
      const cancelled = await this.accountClosureService.cancel(userId);
      if (cancelled) {
        writeStructuredLog({
          level: "info",
          event: "privacy.account_closure.cancelled_by_sign_in",
          message: "Scheduled account closure cancelled because the account holder signed in",
          userId,
          closureRequestId: cancelled.id,
        });
      }
    } catch (error) {
      writeStructuredLog({
        level: "error",
        event: "privacy.account_closure.cancel_on_sign_in_failed",
        message:
          "Sign-in could not cancel a scheduled account closure; the closure may still be pending",
        userId,
        error: (error as Error).message,
      });
    }
  }

  private async issueTokenAndMaybeFundSignup(input: {
    userId: string;
    walletAddress: string;
    role?: string;
    authMode?: AuthMode;
    inviteCode?: string;
    requestedChainId?: number;
    verifiedChainId: number;
    pubKeyX?: string;
    pubKeyY?: string;
    signInEmailProof?: AuthVerifyDto["signInEmailProof"];
  }) {
    // #2662: in invitation mode a passkey with no account behind it needs a
    // valid code before an account is created. Signing in to an existing
    // account is unaffected. The use is counted first and given back if the
    // account cannot be created, so a failure never strands a code.
    let reservation: InvitationReservation | undefined;
    // #2876: a new account opened through the sign-in provider whose address
    // already belongs to an account is refused before any invitation is spent.
    const exists =
      this.invitations?.mode() === "invite" || input.signInEmailProof
        ? await this.authService.accountExists({
            userId: input.userId,
            pubKeyX: input.pubKeyX,
            pubKeyY: input.pubKeyY,
          })
        : true;
    if (!exists && (await signInEmailHasAccount(input.signInEmailProof))) {
      writeStructuredLog({
        level: "info",
        event: "auth.sign_in.email_has_account",
        message: "Refused a second account for an address that already has one",
      });
      return { status: "email_has_account" as const };
    }
    if (this.invitations?.mode() === "invite") {
      if (!exists) {
        if (!input.inviteCode?.trim()) {
          return { status: "invite_required" as const };
        }
        try {
          reservation = await this.invitations.reserve(input.inviteCode, new Date(), { newAccount: true });
        } catch (error) {
          if (error instanceof InvitationRefusedError) {
            return { status: `invite_${error.status}` as const };
          }
          throw error;
        }
      }
    }

    let wallet: Awaited<ReturnType<AuthService["upsertWalletIdentity"]>>;
    try {
      wallet = await this.authService.upsertWalletIdentity({
        userId: input.userId,
        walletAddress: input.walletAddress,
        chainId: input.requestedChainId ?? input.verifiedChainId,
        pubKeyX: input.pubKeyX,
        pubKeyY: input.pubKeyY,
      });
    } catch (error) {
      if (reservation) await this.invitations?.release(reservation);
      throw error;
    }
    const canonicalUserId = wallet.userId ?? input.userId;
    if (reservation) {
      try {
        await this.invitations?.complete(reservation, canonicalUserId);
      } catch (error) {
        writeStructuredLog({
          level: "error",
          event: "auth.invitation.complete_failed",
          message: "An invitation use was counted but could not be tied to the new account",
          userId: canonicalUserId,
          invitationId: reservation.invitationId,
          error: (error as Error).message,
        });
      }
    }

    // Signing in calls off a scheduled erasure — see below. Awaited before the
    // token is issued so the answer to "did my account survive?" is settled by
    // the time the caller holds a session.
    await this.cancelScheduledClosureOnSignIn(canonicalUserId);

    // #2166: stamp the sign-in for account administration. Never throws; a
    // failure must not block sign-in.
    await this.userActivity?.recordSignIn(canonicalUserId);

    const result = this.authService.issueTokenForAddress(canonicalUserId, input.role ?? "listener");
    let signupFaucet: SignupFaucetSent | undefined;
    if (this.signupFaucetService) {
      try {
        const faucetResult = await this.signupFaucetService.maybeFundOnSignup({
          authMode: input.authMode,
          requestedChainId: input.requestedChainId,
          verifiedChainId: input.verifiedChainId,
          userId: canonicalUserId,
          walletAddress: input.walletAddress,
        });
        if (faucetResult.status === "sent") {
          signupFaucet = faucetResult;
          this.eventBus.publish({
            eventName: "wallet.faucet_requested",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            userId: canonicalUserId,
            chainId: faucetResult.chainId,
            amountEth: faucetResult.amountEth,
            amountUsdc: faucetResult.amountUsdc,
            status: "sent",
          });
        }
      } catch (error) {
        console.error("[Auth] Signup faucet failed after token issuance:", error);
      }
    }
    this.eventBus.publish({
      eventName: "identity.authenticated",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      userId: canonicalUserId,
      role: input.role ?? "listener",
      authMode: input.authMode,
      requestedChainId: input.requestedChainId,
      verifiedChainId: input.verifiedChainId,
      signupFaucetSent: Boolean(signupFaucet),
    });
    return {
      ...result,
      ...(canonicalUserId.toLowerCase() !== input.userId.toLowerCase()
        ? { address: canonicalUserId.toLowerCase() }
        : {}),
      ...(signupFaucet ? { signupFaucet } : {}),
    };
  }
}

/** The value after the first "Nonce:" in the signed message, read line by line. */
function nonceFromMessage(message: string): string {
  for (const line of message.split("\n")) {
    const at = line.indexOf("Nonce:");
    if (at >= 0) return line.slice(at + "Nonce:".length).trim();
  }
  return "";
}
