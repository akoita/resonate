import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { timingSafeEqual } from "node:crypto";
import { from, Observable } from "rxjs";
import { switchMap } from "rxjs/operators";
import { runInCatalogScope } from "../../db/catalog_scope";
import { normalizeUserId } from "../identity/user_id";
import { CatalogAccessService } from "./catalog_access.service";
import { SKIP_CATALOG_SCOPE_KEY } from "./skip_catalog_scope.decorator";

/**
 * Runs every HTTP handler inside the caller's catalog scope (#2836).
 *
 * Global, and an interceptor so it runs after the guards: `req.user` is set on
 * routes with an auth guard. Public routes have no guard, so a bearer token
 * sent there is verified here; a missing, invalid or expired token is simply a
 * signed-out viewer (never a 401). Routes marked `@SkipCatalogScope()` and
 * calls carrying the internal service key run unscoped.
 */
@Injectable()
export class CatalogScopeInterceptor implements NestInterceptor {
  private readonly jwt: JwtService;

  constructor(
    private readonly access: CatalogAccessService,
    private readonly reflector: Reflector,
    config: ConfigService,
  ) {
    // Same secret and production rule as AuthModule and JwtStrategy.
    const secret = config.get<string>("JWT_SECRET");
    if (!secret && process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET must be set in production");
    }
    this.jwt = new JwtService({ secret: secret || "dev-secret" });
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_CATALOG_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest();
    if (skip || hasInternalServiceKey(request)) return next.handle();

    const { userId, role } = this.viewer(request);
    return from(this.access.scopeFor(userId, role)).pipe(
      switchMap(
        (scope) =>
          new Observable<unknown>((subscriber) =>
            runInCatalogScope(scope, () => next.handle().subscribe(subscriber)),
          ),
      ),
    );
  }

  private viewer(request: any): { userId: string | null; role: string | null } {
    const user = request?.user;
    if (user && typeof user.userId === "string" && user.userId) {
      return { userId: user.userId, role: typeof user.role === "string" ? user.role : null };
    }
    const header = request?.headers?.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) return { userId: null, role: null };
    try {
      const payload = this.jwt.verify<{ sub?: unknown; role?: unknown }>(header.slice(7).trim());
      if (typeof payload?.sub !== "string" || !payload.sub) return { userId: null, role: null };
      return {
        userId: normalizeUserId(payload.sub),
        role: typeof payload.role === "string" ? payload.role : "listener",
      };
    } catch {
      return { userId: null, role: null };
    }
  }
}

function hasInternalServiceKey(request: any): boolean {
  const configured = process.env.INTERNAL_SERVICE_KEY;
  const sent = request?.headers?.["x-internal-service-key"];
  if (!configured || typeof sent !== "string") return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(configured);
  return a.length === b.length && timingSafeEqual(a, b);
}
