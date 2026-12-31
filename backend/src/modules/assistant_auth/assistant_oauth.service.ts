import { writeStructuredLog } from "../shared/structured_logging";
import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { InjectThrottlerStorage, ThrottlerStorage } from "@nestjs/throttler";
import { createHash, createPublicKey, KeyObject, randomBytes, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "../../db/prisma";
import { AssistantOAuthAdapter } from "./assistant_oauth.adapter";
import { type AssistantOAuthConfig, loadAssistantOAuthConfig } from "./assistant_oauth.config";
import {
  CLAUDE_CALLBACK_PATH,
  CLAUDE_OIDC,
  type ClaudeIdentityClaims,
  ClaudeSignInClient,
  ClaudeSignInError,
  loadClaudeSignInConfig,
} from "./claude_sign_in";
import {
  ASSISTANT_REFRESH_SCOPE,
  ASSISTANT_SCOPES,
  type AssistantScope,
  describeAssistantScopes,
  parseAssistantScopes,
} from "./assistant_scopes";

/** Lifetimes, in seconds. Access tokens are short; refresh tokens rotate on use. */
/** Where the refresh grant leaves the successor token for the response (#3170). */
const REFRESH_SUCCESSOR_STATE = "resonateRefreshSuccessor";

export const ASSISTANT_TOKEN_TTL = {
  accessToken: 15 * 60,
  authorizationCode: 60,
  refreshToken: 30 * 24 * 60 * 60,
  interaction: 10 * 60,
  session: 60 * 60,
  grant: 90 * 24 * 60 * 60,
} as const;

/** Rate limits for the OAuth endpoints and for calls made with an assistant token. */
export const ASSISTANT_RATE_LIMITS = {
  oauthPerAddress: { limit: 60, ttlMs: 60_000 },
  registrationPerAddress: { limit: 10, ttlMs: 60 * 60_000 },
  callsPerClient: { limit: 300, ttlMs: 60_000 },
  callsPerListener: { limit: 120, ttlMs: 60_000 },
} as const;

const LAST_USED_WRITE_INTERVAL_MS = 5 * 60_000;

/** What a verified assistant token allows. */
export type AssistantPrincipal = {
  userId: string;
  clientId: string;
  connectionId: string;
  scopes: AssistantScope[];
  token: string;
  expiresAt: number;
};

export type AssistantTokenCheck =
  | { status: "none" }
  | { status: "invalid"; reason: string }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "ok"; principal: AssistantPrincipal };

type ProviderModule = {
  default?: new (issuer: string, config: Record<string, unknown>) => OidcProvider;
  Provider?: new (issuer: string, config: Record<string, unknown>) => OidcProvider;
  errors: Record<string, new (...args: any[]) => Error>;
};

/** The parts of oidc-provider this service uses. */
type OidcProvider = {
  proxy: boolean;
  callback(): (req: Request, res: Response) => void;
  on(event: string, listener: (...args: any[]) => void): void;
  use(middleware: (ctx: any, next: () => Promise<void>) => Promise<void>): void;
  Interaction: { find(uid: string): Promise<OidcInteraction | undefined> };
  Client: { find(id: string): Promise<OidcClient | undefined> };
  Grant: new (input: { accountId: string; clientId: string }) => OidcGrant;
  interactionDetails(req: Request, res: Response): Promise<{ uid: string }>;
  interactionResult(
    req: Request,
    res: Response,
    result: Record<string, unknown>,
    options?: { mergeWithLastSubmission?: boolean },
  ): Promise<string>;
};

/** Storage kind for a consent the listener gave but the starting browser has not finished. */
const APPROVAL_KIND = "AssistantConsentApproval";

type PendingApproval = {
  /** Same as userId; named so the adapter records it and erasure finds the row. */
  accountId: string;
  userId: string;
  clientId: string;
  scopes: AssistantScope[];
  secretHash: string;
  /** #3004: Claude account to link to `userId` once the starting browser finishes. */
  claudeSubject?: string;
};

/** #3004 storage kinds for "Continue with Claude". */
const CLAUDE_HINT_KIND = "ClaudeSignInHint";
const CLAUDE_REQUEST_KIND = "ClaudeSignInRequest";
const CLAUDE_RESULT_KIND = "ClaudeSignInResult";

/**
 * How a Claude identity matched a Resonate account:
 * - `linked`: this Claude account was linked before; it signs the person in.
 * - `email`: not linked, but Claude's verified email is the confirmed contact
 *   email of an account. The person signs in to that account before linking.
 * - `new`: no account yet. The person creates one with the normal sign-up,
 *   and the Claude account is linked to it.
 */
export type ClaudeMatch = "linked" | "email" | "new";

type ClaudeSignInRequest = {
  uid: string;
  nonce: string;
  codeVerifier: string;
  code?: string;
  error?: string;
};

/**
 * Cookie holding the `state` of the Claude sign-in this browser started: it
 * ties Claude's return to the browser that left for it. Without it, anyone
 * holding a Claude sign-in link for someone else's request could have that
 * person's code land on the request (#3004 review). `state` already travels
 * in the URL, so the cookie adds no new secret.
 */
const CLAUDE_BROWSER_COOKIE = "resonate_claude_signin";

function readCookie(req: Request, name: string): string | null {
  const header = req.headers?.cookie;
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

type ClaudeSignInResult = {
  /** The matched account, if any; named so erasure finds the row. */
  accountId?: string;
  uid: string;
  subject: string;
  email: string | null;
  name: string | null;
  match: ClaudeMatch;
  ticketHash: string;
};

const STATE_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type OidcInteraction = {
  uid: string;
  exp: number;
  returnTo: string;
  result?: unknown;
  prompt: { name: string };
  params: Record<string, unknown>;
  session?: { accountId?: string };
  save(ttl: number): Promise<string>;
};

type OidcClient = {
  clientId: string;
  clientName?: string;
  redirectUris?: string[];
};

type OidcGrant = {
  addOIDCScope(scope: string): void;
  addResourceScope(resource: string, scope: string): void;
  save(): Promise<string>;
};

type NodeModuleApi = typeof import("module");

function nodeModuleApi(): NodeModuleApi {
  return (process as unknown as { getBuiltinModule(id: string): NodeModuleApi }).getBuiltinModule("module");
}

/**
 * oidc-provider checks its options with `value.constructor === Object`. Under
 * Jest, objects built here come from another realm and fail that check, so the
 * options (and what option functions return) are copied into Node's own realm.
 * Outside Jest the realms are the same and this is a plain copy.
 */
function toNativeRealm<T>(value: T): T {
  const api = nodeModuleApi();
  const NativeObject = Object.getPrototypeOf(Object.getPrototypeOf(api)).constructor as ObjectConstructor;
  const NativeArray = (api.builtinModules as unknown as { constructor: ArrayConstructor }).constructor;
  const convert = (input: unknown): unknown => {
    if (Array.isArray(input)) return NativeArray.from(input, convert);
    if (typeof input === "function" && /^class[\s{]/.test(Function.prototype.toString.call(input))) {
      // A class (the storage adapter): build instances whose methods return native values.
      const Cls = input as new (...args: unknown[]) => Record<string, unknown>;
      return function (...args: unknown[]) {
        const instance = new Cls(...args);
        const out = new NativeObject() as Record<string, unknown>;
        for (const key of Object.getOwnPropertyNames(Cls.prototype)) {
          if (key === "constructor" || typeof instance[key] !== "function") continue;
          out[key] = convert((instance[key] as (...a: unknown[]) => unknown).bind(instance));
        }
        return out;
      };
    }
    if (typeof input === "function") {
      const fn = input as (...args: unknown[]) => unknown;
      const wrapped = function (this: unknown, ...args: unknown[]) {
        const out = fn.apply(this, args);
        return out instanceof Promise || (out && typeof (out as Promise<unknown>).then === "function")
          ? (out as Promise<unknown>).then(convert)
          : convert(out);
      };
      return wrapped;
    }
    if (input && typeof input === "object" && Object.getPrototypeOf(input)?.constructor?.name === "Object") {
      const out = new NativeObject() as Record<string, unknown>;
      for (const [key, inner] of Object.entries(input)) out[key] = convert(inner);
      return out;
    }
    return input;
  };
  return convert(value) as T;
}

/**
 * Loads oidc-provider, an ES module. Node 22 can `require` an ES module that
 * has no top-level await. In the app this is a plain `require` with a constant
 * name, so an ahead-of-time compiled build (#3015) includes the package. The
 * Jest runtime cannot require an ES module, so under Jest it asks Node's own
 * module system instead.
 */
function loadOidcProvider(): ProviderModule {
  if (process.env.JEST_WORKER_ID === undefined) {
    return require("oidc-provider") as ProviderModule;
  }
  return nodeModuleApi().createRequire(__filename)("oidc-provider") as ProviderModule;
}

/**
 * Assistant sign-in (#2807, ADR-TE-9): the OAuth 2.1 authorization server an
 * MCP client uses to act for a listener, built on oidc-provider (an OpenID
 * Certified implementation). This service owns the provider, the consent
 * steps the web app drives, token checks for the MCP endpoint, and the
 * Connected assistants list.
 *
 * Only free-action scopes exist (`assistant_scopes.ts`). Every grant, refusal,
 * token and disconnect writes an `AssistantAuditEvent`.
 */
@Injectable()
export class AssistantOAuthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssistantOAuthService.name);
  readonly config: AssistantOAuthConfig;
  private provider?: OidcProvider;
  private providerErrors?: ProviderModule["errors"];
  private publicKeys = new Map<string, KeyObject>();
  private readonly jwt = new JwtService({});
  private loadError?: string;
  /** #3004: set when Claude sign-in is configured. */
  private claude?: ClaudeSignInClient;

  constructor(
    @Optional() private readonly httpAdapterHost?: HttpAdapterHost,
    @Optional() @InjectThrottlerStorage() private readonly rateLimits?: ThrottlerStorage,
  ) {
    this.config = loadAssistantOAuthConfig();
    const claudeConfig = loadClaudeSignInConfig(new URL(this.config.issuer).origin);
    if (claudeConfig.enabled) {
      this.claude = new ClaudeSignInClient(claudeConfig);
    } else {
      this.claudeDisabledReason = claudeConfig.disabledReason;
    }
  }

  private claudeDisabledReason?: string;

  /** Test seam: replaces the Claude client (or turns Claude sign-in off with undefined). */
  setClaudeClientForTests(client: ClaudeSignInClient | undefined) {
    this.claude = client;
  }

  get enabled(): boolean {
    return this.config.enabled && Boolean(this.provider);
  }

  get disabledReason(): string | undefined {
    return this.config.disabledReason ?? this.loadError;
  }

  onModuleInit() {
    if (!this.config.enabled) {
      this.logger.log(`Assistant sign-in is off: ${this.config.disabledReason}`);
      return;
    }
    try {
      this.provider = this.createProvider();
      for (const key of this.config.signingJwks.keys) {
        const { d: _private, ...publicJwk } = key;
        this.publicKeys.set(String(key.kid ?? ""), createPublicKey({ key: publicJwk as any, format: "jwk" }));
      }
      this.mount();
      if (this.config.ephemeralKeys) {
        this.logger.warn(
          "Assistant sign-in is using keys generated at start-up; tokens end when the process restarts (local development only).",
        );
      }
      this.logger.log(`Assistant sign-in is on: issuer ${this.config.issuer}, resource ${this.config.resource}`);
      this.logger.log(
        this.claude ? "Continue with Claude is on" : `Continue with Claude is off: ${this.claudeDisabledReason}`,
      );
    } catch (error) {
      this.provider = undefined;
      this.loadError = error instanceof Error ? error.message : String(error);
      this.logger.error(`Assistant sign-in failed to start: ${this.loadError}`);
    }
  }

  onModuleDestroy() {
    this.provider = undefined;
  }

  // ---------------------------------------------------------------------------
  // The authorization server

  private createProvider(): OidcProvider {
    const mod = loadOidcProvider();
    const ProviderClass = mod.default ?? mod.Provider;
    if (!ProviderClass) throw new Error("oidc-provider did not export a Provider");
    this.providerErrors = mod.errors;
    const config = this.config;
    const secureCookies = config.issuer.startsWith("https://");

    const provider = new ProviderClass(config.issuer, toNativeRealm({
      adapter: AssistantOAuthAdapter,
      jwks: config.signingJwks,
      cookies: {
        keys: config.cookieKeys,
        long: { secure: secureCookies, sameSite: "lax", httpOnly: true },
        short: { secure: secureCookies, sameSite: "lax", httpOnly: true },
      },
      // Only these two OpenID scopes exist; listener permissions are resource scopes.
      scopes: ["openid", ASSISTANT_REFRESH_SCOPE],
      claims: { openid: ["sub"] },
      clientDefaults: {
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        id_token_signed_response_alg: "ES256",
      },
      enabledJWA: {
        idTokenSigningAlgValues: ["ES256"],
        requestObjectSigningAlgValues: ["ES256"],
      },
      responseTypes: ["code"],
      // #3004: Claude adds `idp_hint=claude` when the person chose "Continue with Claude".
      extraParams: ["idp_hint"],
      pkce: { required: () => true },
      features: {
        devInteractions: { enabled: false },
        registration: { enabled: true },
        revocation: { enabled: true },
        rpInitiatedLogout: { enabled: false },
        introspection: { enabled: false },
        resourceIndicators: {
          enabled: true,
          defaultResource: () => config.resource,
          useGrantedResource: () => true,
          getResourceServerInfo: (_ctx: unknown, resourceIndicator: string) => {
            if (resourceIndicator !== config.resource) {
              throw new (this.providerErrors!.InvalidTarget)();
            }
            return {
              scope: ASSISTANT_SCOPES.join(" "),
              audience: config.resource,
              accessTokenTTL: ASSISTANT_TOKEN_TTL.accessToken,
              accessTokenFormat: "jwt",
              jwt: { sign: { alg: "ES256" } },
            };
          },
        },
      },
      extraTokenClaims: (_ctx: unknown, token: { grantId?: string }) =>
        token.grantId ? { gid: token.grantId } : undefined,
      issueRefreshToken: (_ctx: unknown, client: { grantTypeAllowed(type: string): boolean }) =>
        client.grantTypeAllowed("refresh_token"),
      // #3170: a refresh token is replaced on every use. A repeat of a refresh
      // inside the reuse window is not given a replacement of its own: it gets
      // the one the first request received (set on the response below), so no
      // second chain of tokens starts.
      rotateRefreshToken: async (ctx: {
        oidc: { entities: { RefreshToken?: { jti: string } } };
        state: Record<string, unknown>;
      }) => {
        const presented = ctx.oidc.entities.RefreshToken;
        if (!presented) return true;
        const { won, successorId } = await AssistantOAuthAdapter.claimRefreshToken(presented.jti);
        if (won) return true;
        if (!successorId) throw new (this.providerErrors!.InvalidGrant)("refresh in progress, retry");
        writeStructuredLog({
          level: "info",
          event: "assistant_auth.refresh_reused_in_window",
          message: "A spent refresh token was presented again inside the reuse window and got the replacement already issued",
        });
        ctx.state[REFRESH_SUCCESSOR_STATE] = successorId;
        return false;
      },
      ttl: {
        AccessToken: ASSISTANT_TOKEN_TTL.accessToken,
        AuthorizationCode: ASSISTANT_TOKEN_TTL.authorizationCode,
        RefreshToken: ASSISTANT_TOKEN_TTL.refreshToken,
        Interaction: ASSISTANT_TOKEN_TTL.interaction,
        Session: ASSISTANT_TOKEN_TTL.session,
        Grant: ASSISTANT_TOKEN_TTL.grant,
      },
      // The interaction starts on the API origin so its cookie binds the
      // request to the browser that began it (see `consentEntry`).
      interactions: {
        url: (_ctx: unknown, interaction: { uid: string }) => this.consentPath(interaction.uid),
      },
      findAccount: async (_ctx: unknown, sub: string) => {
        const user = await prisma.user.findUnique({
          where: { id: sub },
          select: { id: true, closedAt: true, accountStatus: true },
        });
        if (!user || user.closedAt || user.accountStatus !== "active") return undefined;
        return { accountId: user.id, claims: async () => ({ sub: user.id }) };
      },
      // Public clients call the token and registration endpoints from anywhere.
      clientBasedCORS: () => true,
      renderError: (ctx: { type: string; body: unknown }, out: Record<string, unknown>) => {
        ctx.type = "application/json";
        ctx.body = { error: out.error, error_description: out.error_description };
      },
    }));
    provider.proxy = true;

    // #3170: hand a repeated refresh the token that replaced the spent one.
    provider.use(async (
      ctx: {
        state: Record<string, unknown>;
        body?: unknown;
        oidc?: { entities: { RotatedRefreshToken?: { jti: string }; RefreshToken?: { jti: string } } };
      },
      next: () => Promise<void>,
    ) => {
      await next();
      const rotated = ctx.oidc?.entities.RotatedRefreshToken;
      const replacement = ctx.oidc?.entities.RefreshToken;
      if (rotated && replacement && rotated.jti !== replacement.jti) {
        await AssistantOAuthAdapter.linkRefreshSuccessor(rotated.jti, replacement.jti);
      }
      const successorId = ctx.state[REFRESH_SUCCESSOR_STATE];
      const body = ctx.body as { refresh_token?: unknown } | undefined;
      if (typeof successorId === "string" && body && typeof body === "object" && typeof body.refresh_token === "string") {
        body.refresh_token = successorId;
      }
    });

    provider.on("grant.success", (ctx: any) => {
      void this.recordTokenGrant(ctx).catch((error) =>
        this.logger.warn(`Could not audit a token grant: ${error instanceof Error ? error.message : error}`),
      );
    });
    provider.on("grant.revoked", (_ctx: unknown, grantId: string) => {
      void this.markRevoked(grantId, "client").catch((error) =>
        this.logger.warn(`Could not record a revoked grant: ${error instanceof Error ? error.message : error}`),
      );
    });
    provider.on("server_error", (_ctx: unknown, error: Error) => {
      this.logger.error(`Assistant sign-in server error: ${error.message}`);
    });
    return provider;
  }

  /** Mounts the OAuth endpoints under the issuer's path, plus the RFC 8414 metadata URLs. */
  private mount() {
    const app = this.httpAdapterHost?.httpAdapter?.getInstance?.();
    if (!app || typeof app.use !== "function" || !this.provider) {
      throw new Error("no Express instance to mount the OAuth endpoints on");
    }
    const handler = this.provider.callback();
    const mountPath = new URL(this.config.issuer).pathname.replace(/\/+$/, "") || "/oauth";

    app.use(mountPath, (req: Request, res: Response, next: NextFunction) => {
      normalizeRegistrationScope(req);
      normalizeResourceIndicator(req, this.config.resource);
      normalizeAuthorizationScope(req);
      void this.limitOAuthRequest(req, res)
        .then((allowed) => (allowed ? handler(req, res) : undefined))
        .catch(next);
    });

    // RFC 8414 metadata at the path-inserted and root URLs MCP clients try first.
    const discovery = (req: Request, res: Response) => {
      req.originalUrl = `${mountPath}/.well-known/openid-configuration`;
      req.url = "/.well-known/openid-configuration";
      handler(req, res);
    };
    app.get(`/.well-known/oauth-authorization-server${mountPath}`, discovery);
    app.get("/.well-known/oauth-authorization-server", discovery);
    app.get(`/.well-known/openid-configuration${mountPath}`, discovery);
  }

  private async limitOAuthRequest(req: Request, res: Response): Promise<boolean> {
    const address = req.ip || req.socket?.remoteAddress || "unknown";
    const isRegistration = req.method === "POST" && /\/reg\/?$/.test(req.path);
    const rule = isRegistration
      ? ASSISTANT_RATE_LIMITS.registrationPerAddress
      : ASSISTANT_RATE_LIMITS.oauthPerAddress;
    const key = `assistant-oauth:${isRegistration ? "reg" : "all"}:${address}`;
    const blocked = await this.hit(key, rule);
    if (blocked === null) return true;
    res.setHeader("Retry-After", String(blocked));
    res.status(429).json({ error: "rate_limited", error_description: "Too many requests; try again shortly." });
    return false;
  }

  /** Counts a hit; returns null when allowed, or the seconds until the key unblocks. */
  private async hit(key: string, rule: { limit: number; ttlMs: number }): Promise<number | null> {
    if (!this.rateLimits) return null;
    const record = await this.rateLimits.increment(key, rule.ttlMs, rule.limit, rule.ttlMs, "assistant");
    if (!record.isBlocked) return null;
    return Math.max(1, Math.ceil(record.timeToBlockExpire || record.timeToExpire || 1));
  }

  // ---------------------------------------------------------------------------
  // Consent, driven by the web app

  private requireProvider(): OidcProvider {
    if (!this.provider) throw new NotFoundException("Assistant sign-in is not available");
    return this.provider;
  }

  private async pendingInteraction(uid: string) {
    const provider = this.requireProvider();
    const interaction = await provider.Interaction.find(uid);
    if (!interaction) throw new NotFoundException("This sign-in request has expired. Start again from your assistant.");
    if (interaction.result) throw new ConflictException("This sign-in request was already answered.");
    const clientId = String(interaction.params.client_id ?? "");
    const client = await provider.Client.find(clientId);
    if (!client) throw new NotFoundException("The assistant that asked is no longer registered.");
    return { interaction, client };
  }

  private requestedScopes(interaction: OidcInteraction): AssistantScope[] {
    const requested = parseAssistantScopes(String(interaction.params.scope ?? ""));
    // An assistant that names no listener scope asks for the full free set,
    // which the consent screen lists in full before anything is granted.
    return requested.length > 0 ? requested : [...ASSISTANT_SCOPES];
  }

  private redirectHost(interaction: OidcInteraction, client: OidcClient): string | null {
    const uri = String(interaction.params.redirect_uri ?? client.redirectUris?.[0] ?? "");
    try {
      return new URL(uri).host || new URL(uri).protocol.replace(/:$/, "");
    } catch {
      return null;
    }
  }

  private clientName(client: OidcClient): string {
    const name = (client.clientName ?? "").trim().slice(0, 80);
    return name || "An unnamed assistant";
  }

  /** What the consent screen shows. */
  async describeInteraction(uid: string) {
    const { interaction, client } = await this.pendingInteraction(uid);
    const scopes = this.requestedScopes(interaction);
    return {
      uid: interaction.uid,
      client: {
        id: client.clientId,
        name: this.clientName(client),
        redirectHost: this.redirectHost(interaction, client),
        // Clients register themselves; Resonate has not reviewed any of them.
        verified: false,
      },
      scopes: describeAssistantScopes(scopes),
      staysConnected: true,
      expiresAt: new Date(interaction.exp * 1000).toISOString(),
    };
  }

  /** API path where an interaction starts; the library sets its cookie for this path. */
  private consentPath(uid: string): string {
    return `/assistant-auth/consent/${encodeURIComponent(uid)}`;
  }

  /**
   * First stop of a sign-in request, on the API origin, in the browser that
   * started it: confirms that browser holds the request's cookie, then sends
   * it to the web app's consent page.
   */
  async consentEntry(uid: string, req: Request, res: Response) {
    const provider = this.requireProvider();
    const details = await provider.interactionDetails(req, res).catch(() => null);
    if (!details || details.uid !== uid) {
      res.status(400).type("text/plain").send("This sign-in request has expired. Start again from your assistant.");
      return;
    }
    const claudeUrl = await this.startClaudeSignInOnce(uid, res).catch((error: unknown) => {
      this.logger.warn(`Could not start Claude sign-in: ${error instanceof Error ? error.message : error}`);
      return null;
    });
    if (claudeUrl) {
      res.redirect(303, claudeUrl);
      return;
    }
    res.redirect(303, `${this.config.consentUrl}?uid=${encodeURIComponent(uid)}`);
  }

  // ---------------------------------------------------------------------------
  // Continue with Claude (#3004)

  get claudeSignInEnabled(): boolean {
    return Boolean(this.claude);
  }

  /**
   * When the request carries `idp_hint=claude`, sends the browser to Claude
   * once per request (a second visit goes to the normal consent page, which
   * avoids redirect loops). Returns the Claude URL, or null.
   */
  private async startClaudeSignInOnce(uid: string, res: Response): Promise<string | null> {
    if (!this.claude) return null;
    const { interaction } = await this.pendingInteraction(uid);
    if (interaction.params.idp_hint !== "claude") return null;
    const ttl = Math.max(1, interaction.exp - Math.floor(Date.now() / 1000));
    // First visit wins: only the request that creates the marker goes to Claude.
    const created = await prisma.assistantOAuthRecord
      .create({
        data: {
          kind: CLAUDE_HINT_KIND,
          id: uid,
          payload: { uid },
          uid,
          expiresAt: new Date(Date.now() + ttl * 1000),
        },
      })
      .then(() => true)
      .catch(() => false);
    if (!created) return null;
    const start = this.claude.start();
    const request: ClaudeSignInRequest = { uid, nonce: start.nonce, codeVerifier: start.codeVerifier };
    await new AssistantOAuthAdapter(CLAUDE_REQUEST_KIND).upsert(start.state, request, ttl);
    // Lax: sent on the top-level return from Claude, not on cross-site subrequests.
    res.cookie(CLAUDE_BROWSER_COOKIE, start.state, {
      httpOnly: true,
      secure: this.config.issuer.startsWith("https://"),
      sameSite: "lax",
      path: CLAUDE_CALLBACK_PATH,
      maxAge: ttl * 1000,
    });
    return start.url;
  }

  /** Deletes a stored record and returns it, so only one caller ever gets it. */
  private async take<T>(kind: string, id: string): Promise<T | undefined> {
    const payload = await new AssistantOAuthAdapter(kind).find(id);
    if (!payload) return undefined;
    const { count } = await prisma.assistantOAuthRecord.deleteMany({ where: { kind, id } });
    return count === 1 ? (payload as unknown as T) : undefined;
  }

  private claudeErrorPage(res: Response) {
    res
      .status(400)
      .type("text/plain")
      .send("This Claude sign-in could not be used. Start again from Claude.");
  }

  /**
   * Claude returns the browser here (the redirect URI registered in the
   * Console). This path does not carry the sign-in request's cookie, so it
   * only checks `state` and `iss`, keeps the code, and moves the browser on to
   * the request's own path, where the cookie proves it is the same browser.
   */
  async claudeCallback(query: Record<string, unknown>, req: Request, res: Response) {
    const state = typeof query.state === "string" && STATE_PATTERN.test(query.state) ? query.state : "";
    const store = new AssistantOAuthAdapter(CLAUDE_REQUEST_KIND);
    const request = state ? ((await store.find(state)) as ClaudeSignInRequest | undefined) : undefined;
    // An unknown state, or another browser than the one that left for Claude: an error page here, never the assistant's redirect.
    const startedState = readCookie(req, CLAUDE_BROWSER_COOKIE);
    if (!request || request.code || request.error || !startedState) return this.claudeErrorPage(res);
    const expected = Buffer.from(sha256(state), "hex");
    const given = Buffer.from(sha256(startedState), "hex");
    if (!timingSafeEqual(expected, given)) return this.claudeErrorPage(res);

    const code = typeof query.code === "string" && query.code.length <= 2048 ? query.code : "";
    const error = typeof query.error === "string" ? query.error.slice(0, 64) : "";
    if (!code && !error) return this.claudeErrorPage(res);
    // A code is used only with the right issuer. An error without one still
    // returns to the normal page, which exchanges nothing.
    if (code && query.iss !== CLAUDE_OIDC.issuer) return this.claudeErrorPage(res);
    if (query.iss !== undefined && query.iss !== CLAUDE_OIDC.issuer) return this.claudeErrorPage(res);
    res.clearCookie(CLAUDE_BROWSER_COOKIE, { path: CLAUDE_CALLBACK_PATH });
    const { interaction } = await this.pendingInteraction(request.uid).catch(() => ({ interaction: null }));
    if (!interaction) return this.claudeErrorPage(res);
    await store.upsert(
      state,
      { ...request, ...(code ? { code } : { error: error || "server_error" }) },
      Math.max(1, interaction.exp - Math.floor(Date.now() / 1000)),
    );
    res.redirect(303, `${new URL(this.config.issuer).origin}${this.consentPath(request.uid)}/claude?state=${state}`);
  }

  /**
   * Second stop after Claude, in the browser that started the request (its
   * cookie is checked): exchanges the code, validates the ID token, finds the
   * account, then shows the permission screen.
   */
  async claudeReturn(uid: string, state: string, req: Request, res: Response) {
    const provider = this.requireProvider();
    const details = await provider.interactionDetails(req, res).catch(() => null);
    if (!this.claude || !details || details.uid !== uid || !STATE_PATTERN.test(state)) {
      return this.claudeErrorPage(res);
    }
    const request = await this.take<ClaudeSignInRequest>(CLAUDE_REQUEST_KIND, state);
    if (!request || request.uid !== uid) return this.claudeErrorPage(res);
    const consent = `${this.config.consentUrl}?uid=${encodeURIComponent(uid)}`;
    // The person cancelled at Claude, or Claude failed: the normal page offers another way in, or Cancel.
    if (!request.code) {
      res.redirect(303, `${consent}&claude_error=${request.error === "access_denied" ? "cancelled" : "failed"}`);
      return;
    }

    let claims: ClaudeIdentityClaims;
    try {
      claims = await this.claude.finish({ code: request.code, codeVerifier: request.codeVerifier, nonce: request.nonce });
    } catch (error) {
      const message = error instanceof ClaudeSignInError || error instanceof Error ? error.message : String(error);
      this.logger.warn(`Claude sign-in failed: ${message}`);
      res.redirect(303, `${consent}&claude_error=failed`);
      return;
    }

    const { interaction } = await this.pendingInteraction(uid);
    let matched: { match: ClaudeMatch; userId?: string };
    try {
      matched = await this.matchClaudeAccount(claims);
    } catch {
      res.redirect(303, `${consent}&claude_error=unavailable`);
      return;
    }
    const { match, userId } = matched;
    const ticket = randomBytes(32).toString("base64url");
    const result: ClaudeSignInResult = {
      ...(userId ? { accountId: userId } : {}),
      uid,
      subject: claims.sub,
      email: claims.email,
      name: claims.name,
      match,
      ticketHash: sha256(ticket),
    };
    await new AssistantOAuthAdapter(CLAUDE_RESULT_KIND).upsert(
      uid,
      result,
      Math.max(1, interaction.exp - Math.floor(Date.now() / 1000)),
    );
    res.redirect(303, `${consent}&claude=${ticket}`);
  }

  /** Linked Claude account first, then a verified email that is a confirmed contact email. */
  private async matchClaudeAccount(claims: ClaudeIdentityClaims): Promise<{ match: ClaudeMatch; userId?: string }> {
    const linked = await prisma.claudeIdentity.findUnique({
      where: { subject: claims.sub },
      select: { user: { select: { id: true, closedAt: true, accountStatus: true } } },
    });
    if (linked) {
      const user = linked.user;
      if (!user.closedAt && user.accountStatus === "active") return { match: "linked", userId: user.id };
      // A closed or suspended account cannot be signed in to; nor can a new one take its Claude account.
      throw new ConflictException("The Resonate account linked to this Claude account cannot be used.");
    }
    if (claims.email) {
      const contact = await prisma.contactEmail.findFirst({
        where: { addressNormalized: claims.email.toLowerCase(), status: "confirmed" },
        select: { userId: true },
      });
      if (contact) return { match: "email", userId: contact.userId };
    }
    return { match: "new" };
  }

  /** The Claude sign-in of a request, if the ticket is its own. */
  private async claudeResult(uid: string, ticket: string): Promise<ClaudeSignInResult> {
    const result = (await new AssistantOAuthAdapter(CLAUDE_RESULT_KIND).find(uid)) as
      | ClaudeSignInResult
      | undefined;
    if (!result || !ticket) throw new NotFoundException("This Claude sign-in has expired. Start again from Claude.");
    const expected = Buffer.from(result.ticketHash, "hex");
    const given = Buffer.from(sha256(ticket), "hex");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      throw new NotFoundException("This Claude sign-in has expired. Start again from Claude.");
    }
    return result;
  }

  /** What the permission screen shows after "Continue with Claude". */
  async describeClaudeInteraction(uid: string, ticket: string) {
    const result = await this.claudeResult(uid, ticket);
    return {
      ...(await this.describeInteraction(uid)),
      claude: { match: result.match, email: result.email, name: result.name },
    };
  }

  /** Allow, for a Claude account already linked to a Resonate account: Claude's sign-in is the login. */
  async approveWithClaude(uid: string, ticket: string) {
    const result = await this.claudeResult(uid, ticket);
    if (result.match !== "linked" || !result.accountId) {
      throw new ConflictException("Sign in to Resonate to finish connecting.");
    }
    // The account may have been unlinked, closed or suspended since the Claude sign-in.
    const link = await prisma.claudeIdentity.findUnique({
      where: { subject: result.subject },
      select: { userId: true, user: { select: { closedAt: true, accountStatus: true } } },
    });
    if (!link || link.userId !== result.accountId || link.user.closedAt || link.user.accountStatus !== "active") {
      throw new ConflictException("This Resonate account can't be used. Start again from Claude.");
    }
    return this.approveInteraction(uid, result.accountId, { claudeSubject: result.subject });
  }

  async denyWithClaude(uid: string, ticket: string) {
    const result = await this.claudeResult(uid, ticket);
    return this.denyInteraction(uid, result.match === "linked" ? (result.accountId ?? null) : null);
  }

  /**
   * Which Claude account a Resonate sign-in on the same request may link. An
   * email match links only to the account that owns that email; a new
   * person links to the account they just signed in to or created.
   */
  async claudeSubjectForSignedIn(uid: string, ticket: string, userId: string): Promise<string | undefined> {
    const result = await this.claudeResult(uid, ticket);
    if (result.match === "new") return result.subject;
    return result.accountId === userId ? result.subject : undefined;
  }

  /** Links a Claude account to a Resonate account, unless either is already linked elsewhere. */
  private async linkClaudeIdentity(userId: string, subject: string) {
    const existing = await prisma.claudeIdentity.findUnique({ where: { subject } });
    if (existing) {
      if (existing.userId === userId) {
        await prisma.claudeIdentity.update({ where: { subject }, data: { lastSignInAt: new Date() } });
      }
      return;
    }
    await prisma.claudeIdentity
      .create({ data: { subject, userId, lastSignInAt: new Date() } })
      .catch(() => undefined); // The account already has another Claude account linked: keep it.
  }

  /**
   * The listener allowed the assistant. Nothing is granted yet: the approval
   * waits for the browser that started the request to finish it, carrying both
   * that request's cookie and the one-time secret returned here (#2807). A
   * listener tricked into approving someone else's request therefore grants
   * nothing: their browser lacks the cookie, and the starter lacks the secret.
   */
  async approveInteraction(uid: string, userId: string, options: { claudeSubject?: string } = {}) {
    const { interaction, client } = await this.pendingInteraction(uid);
    const scopes = this.requestedScopes(interaction);
    // First answer wins: a later Allow cannot replace a pending approval.
    if (await new AssistantOAuthAdapter(APPROVAL_KIND).find(uid)) {
      throw new ConflictException("This sign-in request was already answered.");
    }
    const secret = randomBytes(32).toString("base64url");
    const approval: PendingApproval = {
      accountId: userId,
      userId,
      clientId: client.clientId,
      scopes,
      secretHash: sha256(secret),
      ...(options.claudeSubject ? { claudeSubject: options.claudeSubject } : {}),
    };
    await new AssistantOAuthAdapter(APPROVAL_KIND).upsert(
      uid,
      approval,
      Math.max(1, interaction.exp - Math.floor(Date.now() / 1000)),
    );
    const finish = `${new URL(this.config.issuer).origin}${this.consentPath(uid)}/finish?s=${secret}`;
    return { redirectTo: finish };
  }

  /**
   * Last stop, in the browser that started the request: needs the request's
   * cookie and the approval's secret. Creates the grant and the connection,
   * then hands the browser back to the authorization server.
   */
  async finishApproval(uid: string, secret: string, req: Request, res: Response) {
    const provider = this.requireProvider();
    const refuse = () =>
      res.status(400).type("text/plain").send("This sign-in could not be finished. Start again from your assistant.");

    const details = await provider.interactionDetails(req, res).catch(() => null);
    if (!details || details.uid !== uid || !secret) return refuse();

    const store = new AssistantOAuthAdapter(APPROVAL_KIND);
    const approval = (await store.find(uid)) as PendingApproval | undefined;
    if (!approval) return refuse();
    const expected = Buffer.from(approval.secretHash, "hex");
    const given = Buffer.from(sha256(secret), "hex");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return refuse();
    await store.destroy(uid);

    const { interaction, client } = await this.pendingInteraction(uid);
    if (client.clientId !== approval.clientId) return refuse();
    const { userId, scopes } = approval;

    const grant = new provider.Grant({ accountId: userId, clientId: client.clientId });
    const requestedOidc = String(interaction.params.scope ?? "").split(/\s+/);
    const oidcScopes = ["openid", ASSISTANT_REFRESH_SCOPE].filter((scope) => requestedOidc.includes(scope));
    if (oidcScopes.length > 0) grant.addOIDCScope(oidcScopes.join(" "));
    grant.addResourceScope(this.config.resource, scopes.join(" "));
    const grantId = await grant.save();

    // One live connection per assistant: a new consent replaces the old one.
    const previous = await prisma.assistantConnection.findMany({
      where: { userId, clientId: client.clientId, revokedAt: null },
      select: { grantId: true },
    });
    for (const old of previous) await this.revokeGrant(old.grantId, userId, "replaced");

    const connection = await prisma.assistantConnection.create({
      data: {
        userId,
        clientId: client.clientId,
        clientName: this.clientName(client),
        redirectHost: this.redirectHost(interaction, client),
        grantId,
        scopes,
      },
    });
    await this.audit({ userId, clientId: client.clientId, connectionId: connection.id, action: "granted", scopes });
    if (approval.claudeSubject) {
      await this.linkClaudeIdentity(userId, approval.claudeSubject).catch((error) =>
        this.logger.warn(`Could not link a Claude account: ${error instanceof Error ? error.message : error}`),
      );
      await new AssistantOAuthAdapter(CLAUDE_RESULT_KIND).destroy(uid);
    }

    // Housekeeping: drop expired codes, tokens and sessions (indexed delete).
    await AssistantOAuthAdapter.pruneExpired().catch(() => undefined);

    const returnTo = await provider.interactionResult(
      req,
      res,
      { login: { accountId: userId }, consent: { grantId } },
      { mergeWithLastSubmission: false },
    );
    res.redirect(303, returnTo);
  }

  /** The listener said no: the assistant gets `access_denied`. */
  async denyInteraction(uid: string, userId: string | null) {
    const { interaction, client } = await this.pendingInteraction(uid);
    await this.audit({ userId, clientId: client.clientId, action: "denied", scopes: this.requestedScopes(interaction) });
    interaction.result = { error: "access_denied", error_description: "The listener did not allow access." };
    await interaction.save(Math.max(1, interaction.exp - Math.floor(Date.now() / 1000)));
    return { redirectTo: interaction.returnTo };
  }

  // ---------------------------------------------------------------------------
  // Connected assistants

  private async grantExists(grantId: string): Promise<boolean> {
    const grant = await prisma.assistantOAuthRecord.findUnique({
      where: { kind_id: { kind: "Grant", id: grantId } },
      select: { expiresAt: true },
    });
    return Boolean(grant && (!grant.expiresAt || grant.expiresAt.getTime() > Date.now()));
  }

  async listConnections(userId: string) {
    const candidates = await prisma.assistantConnection.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    // A connection whose grant the library revoked or let expire is gone.
    const rows = [];
    for (const row of candidates) {
      if (await this.grantExists(row.grantId)) {
        rows.push(row);
      } else {
        await this.markRevoked(row.grantId, "client").catch(() => undefined);
      }
    }
    return rows.map((row) => ({
      id: row.id,
      clientName: row.clientName,
      redirectHost: row.redirectHost,
      scopes: describeAssistantScopes(row.scopes),
      connectedAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      // #2810: only meaningful when the listener granted taste:read.
      taste: row.scopes.includes("taste:read")
        ? { sharing: row.tasteSharing, lastReadAt: row.tasteLastReadAt?.toISOString() ?? null }
        : null,
    }));
  }

  /**
   * Turns sharing the taste summary with one assistant on or off without
   * disconnecting it (#2810). Off takes effect on the assistant's next call.
   */
  async setTasteSharing(userId: string, connectionId: string, enabled: boolean) {
    const connection = await prisma.assistantConnection.findFirst({
      where: { id: connectionId, userId, revokedAt: null },
    });
    if (!connection || !connection.scopes.includes("taste:read")) {
      throw new NotFoundException("No connected assistant with taste summary access");
    }
    if (connection.tasteSharing !== enabled) {
      await prisma.assistantConnection.update({ where: { id: connection.id }, data: { tasteSharing: enabled } });
      await this.audit({
        userId,
        clientId: connection.clientId,
        connectionId: connection.id,
        action: enabled ? "taste_sharing_on" : "taste_sharing_off",
        scopes: ["taste:read"],
      });
    }
    return { sharing: enabled };
  }

  async disconnect(userId: string, connectionId: string) {
    const connection = await prisma.assistantConnection.findFirst({
      where: { id: connectionId, userId, revokedAt: null },
    });
    if (!connection) throw new NotFoundException("No such connected assistant");
    await this.revokeGrant(connection.grantId, userId, "listener");
    return { disconnected: true };
  }

  /**
   * An admin takes one assistant's access away from every listener (#2863).
   * Each live connection loses its tokens and is marked revoked, exactly as if
   * the listener had disconnected it. A listener can connect it again later.
   */
  async revokeClient(clientId: string): Promise<{ revoked: number }> {
    const connections = await prisma.assistantConnection.findMany({
      where: { clientId, revokedAt: null },
      select: { grantId: true },
    });
    for (const connection of connections) await this.revokeGrant(connection.grantId, null, "admin");
    return { revoked: connections.length };
  }

  /** Deletes every token the grant issued and marks the connection revoked. */
  private async revokeGrant(
    grantId: string,
    userId: string | null,
    by: "listener" | "replaced" | "client" | "admin",
  ) {
    await AssistantOAuthAdapter.revokeEverythingForGrant(grantId);
    await this.markRevoked(grantId, by, userId);
  }

  private async markRevoked(
    grantId: string,
    by: "listener" | "replaced" | "client" | "admin",
    userId?: string | null,
  ) {
    const connection = await prisma.assistantConnection.findUnique({ where: { grantId } });
    if (!connection || connection.revokedAt) return;
    await prisma.assistantConnection.update({ where: { id: connection.id }, data: { revokedAt: new Date() } });
    await this.audit({
      userId: userId ?? connection.userId,
      clientId: connection.clientId,
      connectionId: connection.id,
      action: "revoked",
      scopes: connection.scopes,
    });
    this.logger.log(`Assistant connection ${connection.id} revoked (${by})`);
  }

  private async recordTokenGrant(ctx: any) {
    const grantType = String(ctx?.oidc?.params?.grant_type ?? "");
    const grantId = ctx?.oidc?.entities?.AccessToken?.grantId ?? ctx?.oidc?.entities?.RefreshToken?.grantId;
    if (!grantId) return;
    const connection = await prisma.assistantConnection.findUnique({ where: { grantId } });
    if (!connection) return;
    await this.audit({
      userId: connection.userId,
      clientId: connection.clientId,
      connectionId: connection.id,
      action: grantType === "refresh_token" ? "token_refreshed" : "token_issued",
      scopes: connection.scopes,
    });
  }

  private async audit(event: {
    userId: string | null;
    clientId: string;
    connectionId?: string;
    action:
      | "granted"
      | "denied"
      | "token_issued"
      | "token_refreshed"
      | "revoked"
      | "taste_sharing_on"
      | "taste_sharing_off";
    scopes: string[];
  }) {
    await prisma.assistantAuditEvent.create({
      data: {
        userId: event.userId,
        clientId: event.clientId,
        connectionId: event.connectionId ?? null,
        action: event.action,
        scopes: event.scopes,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Token checks for the MCP endpoint

  /**
   * Checks the `Authorization: Bearer` header of an MCP request. No header is
   * `none` (the public tools still work); a bad, expired or disconnected token
   * is `invalid`.
   */
  async checkBearer(authorization: string | string[] | undefined): Promise<AssistantTokenCheck> {
    const header = Array.isArray(authorization) ? authorization[0] : authorization;
    if (!header) return { status: "none" };
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
    if (!match) return { status: "invalid", reason: "malformed authorization header" };
    if (!this.enabled) return { status: "invalid", reason: "assistant sign-in is not available" };
    const token = match[1];

    let claims: Record<string, unknown>;
    try {
      const decoded = this.jwt.decode(token, { complete: true }) as { header?: { kid?: string } } | null;
      const key = this.publicKeys.get(String(decoded?.header?.kid ?? ""));
      if (!key) return { status: "invalid", reason: "unknown signing key" };
      claims = await this.jwt.verifyAsync(token, {
        publicKey: key.export({ format: "pem", type: "spki" }) as string,
        algorithms: ["ES256"],
        issuer: this.config.issuer,
        audience: this.config.resource,
      });
    } catch {
      return { status: "invalid", reason: "token is invalid or expired" };
    }

    const userId = typeof claims.sub === "string" ? claims.sub : "";
    const clientId = typeof claims.client_id === "string" ? claims.client_id : "";
    const grantId = typeof claims.gid === "string" ? claims.gid : "";
    if (!userId || !clientId || !grantId) return { status: "invalid", reason: "token is missing claims" };

    const connection = await prisma.assistantConnection.findUnique({ where: { grantId } });
    if (!connection || connection.revokedAt || connection.userId !== userId || connection.clientId !== clientId) {
      return { status: "invalid", reason: "the listener disconnected this assistant" };
    }
    // A closed or suspended account acts through no assistant, even before its
    // short-lived access token expires.
    const account = await prisma.user.findUnique({
      where: { id: userId },
      select: { closedAt: true, accountStatus: true },
    });
    if (!account || account.closedAt || account.accountStatus !== "active") {
      return { status: "invalid", reason: "this account cannot use assistants right now" };
    }
    // The grant is the authority: the library deletes it when it revokes (for
    // example on refresh token reuse) before our own record catches up.
    if (!(await this.grantExists(grantId))) {
      await this.markRevoked(grantId, "client").catch(() => undefined);
      return { status: "invalid", reason: "this assistant's access was revoked" };
    }

    const clientBlock = await this.hit(`assistant-call:client:${clientId}`, ASSISTANT_RATE_LIMITS.callsPerClient);
    const listenerBlock = await this.hit(`assistant-call:listener:${userId}`, ASSISTANT_RATE_LIMITS.callsPerListener);
    const retry = Math.max(clientBlock ?? 0, listenerBlock ?? 0);
    if (retry > 0) return { status: "rate_limited", retryAfterSeconds: retry };

    if (!connection.lastUsedAt || Date.now() - connection.lastUsedAt.getTime() > LAST_USED_WRITE_INTERVAL_MS) {
      await prisma.assistantConnection
        .update({ where: { id: connection.id }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);
    }

    // A token never carries more than the connection holds.
    const tokenScopes = parseAssistantScopes(typeof claims.scope === "string" ? claims.scope : "");
    // Sharing the taste summary can be switched off per assistant (#2810).
    const scopes = tokenScopes.filter(
      (scope) => connection.scopes.includes(scope) && (scope !== "taste:read" || connection.tasteSharing),
    );
    return {
      status: "ok",
      principal: {
        userId,
        clientId,
        connectionId: connection.id,
        scopes,
        token,
        expiresAt: typeof claims.exp === "number" ? claims.exp : 0,
      },
    };
  }

  /** RFC 9728 protected resource metadata for the MCP endpoint. */
  protectedResourceMetadata() {
    return {
      resource: this.config.resource,
      authorization_servers: this.enabled ? [this.config.issuer] : [],
      scopes_supported: [...ASSISTANT_SCOPES],
      bearer_methods_supported: ["header"],
      resource_name: "Resonate",
      resource_documentation: "https://github.com/akoita/resonate/blob/main/docs/features/assistant-sign-in.md",
    };
  }

  /** The `WWW-Authenticate` header for a 401 or 403 from the MCP endpoint. */
  wwwAuthenticate(options: { error?: "invalid_token" | "insufficient_scope"; scope?: string } = {}) {
    const parts = [];
    if (options.error) parts.push(`error="${options.error}"`);
    if (options.scope) parts.push(`scope="${options.scope}"`);
    parts.push(`resource_metadata="${this.config.resourceMetadataUrl}"`);
    return `Bearer ${parts.join(", ")}`;
  }
}

/**
 * MCP clients (Claude among them) copy the resource's `scopes_supported`
 * into the `scope` of their registration request. Listener permissions are
 * resource scopes granted through resource indicators, not client metadata,
 * and oidc-provider refuses a registration naming a scope it does not issue as
 * an OpenID scope. Keep only the OpenID scopes, so registration succeeds and
 * the listener still chooses the permissions on the consent page.
 */
export function normalizeRegistrationScope(req: { method?: string; path?: string; body?: unknown }) {
  if (req.method !== "POST" || !/\/reg\/?$/.test(req.path ?? "")) return;
  const body = req.body as { scope?: unknown } | undefined;
  if (!body || typeof body !== "object" || typeof body.scope !== "string") return;
  const kept = body.scope
    .split(/\s+/)
    .filter((scope) => scope === "openid" || scope === ASSISTANT_REFRESH_SCOPE);
  if (kept.length > 0) body.scope = [...new Set(kept)].join(" ");
  else delete body.scope;
}


/**
 * Some MCP clients send the server address the person typed as the
 * `resource` indicator, which may end in a slash (`…/mcp/`). Tokens are
 * minted for the one canonical resource, so a trailing-slash spelling of it
 * is read as the resource itself rather than refused as an unknown target.
 * Any other value is left for oidc-provider to refuse. oidc-provider reads
 * the query from `req.url` and a form body from the parsed `req.body`.
 */
export function normalizeResourceIndicator(req: { url?: string; body?: unknown }, resource: string) {
  // A loop, not a regular expression: the value comes from the request.
  const withoutTrailingSlashes = (input: string) => {
    let end = input.length;
    while (end > 0 && input.charCodeAt(end - 1) === 47) end -= 1;
    return input.slice(0, end);
  };
  const canonical = (input: string) =>
    input !== resource && withoutTrailingSlashes(input) === resource ? resource : input;

  if (typeof req.url === "string" && req.url.includes("resource=")) {
    const queryAt = req.url.indexOf("?");
    if (queryAt >= 0) {
      const params = new URLSearchParams(req.url.slice(queryAt + 1));
      const values = params.getAll("resource");
      const fixed = values.map(canonical);
      if (fixed.some((value, index) => value !== values[index])) {
        params.delete("resource");
        for (const value of fixed) params.append("resource", value);
        req.url = `${req.url.slice(0, queryAt)}?${params.toString()}`;
      }
    }
  }

  if (req.body && typeof req.body === "object") {
    const body = req.body as Record<string, unknown>;
    if (typeof body.resource === "string") body.resource = canonical(body.resource);
    else if (Array.isArray(body.resource)) {
      body.resource = body.resource.map((value) => (typeof value === "string" ? canonical(value) : value));
    }
  }
}

/**
 * An assistant that names no listener permission in its sign-in request (for
 * example ChatGPT, which asks for the advertised OpenID scopes only) is asking
 * for the whole free set: the consent page lists it in full, and the token
 * must then carry what the listener allowed. oidc-provider only puts requested
 * scopes in a token, so the request is completed with the free scopes here.
 * A request naming any listener scope is left exactly as sent.
 */
export function normalizeAuthorizationScope(req: { method?: string; path?: string; url?: string; body?: unknown }) {
  if (!/^\/auth\/?$/.test(req.path ?? "")) return;
  const complete = (scope: unknown): string | undefined => {
    const requested = typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : [];
    if (requested.some((value) => (ASSISTANT_SCOPES as readonly string[]).includes(value))) return undefined;
    return [...requested, ...ASSISTANT_SCOPES].join(" ");
  };

  if (req.method === "GET" && typeof req.url === "string") {
    const queryAt = req.url.indexOf("?");
    const params = new URLSearchParams(queryAt >= 0 ? req.url.slice(queryAt + 1) : "");
    // A request object or pushed request carries its own parameters.
    if (params.has("request") || params.has("request_uri")) return;
    const scope = complete(params.get("scope"));
    if (scope === undefined) return;
    params.set("scope", scope);
    req.url = `${queryAt >= 0 ? req.url.slice(0, queryAt) : req.url}?${params.toString()}`;
  } else if (req.method === "POST" && req.body && typeof req.body === "object") {
    const body = req.body as Record<string, unknown>;
    if (body.request || body.request_uri) return;
    const scope = complete(body.scope);
    if (scope !== undefined) body.scope = scope;
  }
}
