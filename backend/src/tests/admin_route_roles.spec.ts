/**
 * Every route under an `admin` or `operator` path answers admins and operators
 * only, and so do the review actions behind staff pages whose path does not say
 * so. A new admin route without `@Roles` fails here.
 */
import "reflect-metadata";
import { execSync } from "child_process";
import * as path from "path";
import request from "supertest";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { AdminAccessController } from "../modules/admin_access/admin_access.controller";
import { ROLES_KEY } from "../modules/auth/roles.decorator";
import { authToken, createControllerTestApp } from "./e2e-helpers";

/** Staff-only routes that live under a public path. */
const STAFF_ROUTES_ELSEWHERE = [
  "GET metadata/disputes/pending",
  "PATCH metadata/disputes/:id/review",
  "PATCH metadata/disputes/:id/resolve",
  "PATCH metadata/disputes/:id/escalate-jury",
  "PATCH metadata/disputes/:id/finalize-jury",
];

const list = (value: unknown): string[] => (Array.isArray(value) ? value : [value ?? ""]).map(String);

function allRoutes(): Array<{ route: string; roles: string[] }> {
  const srcDir = path.join(__dirname, "..");
  const files = execSync("find modules -name '*.controller.ts'", { cwd: srcDir }).toString().split("\n").filter(Boolean);
  return files.flatMap((file) =>
    Object.values(require(path.join(srcDir, file))).flatMap((controller) => {
      if (typeof controller !== "function" || Reflect.getMetadata(PATH_METADATA, controller) === undefined) return [];
      const classRoles: string[] = Reflect.getMetadata(ROLES_KEY, controller) ?? [];
      return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
        const handler = Object.getOwnPropertyDescriptor(controller.prototype, name)?.value;
        const method = typeof handler === "function" ? Reflect.getMetadata(METHOD_METADATA, handler) : undefined;
        if (method === undefined) return [];
        const roles: string[] = Reflect.getMetadata(ROLES_KEY, handler) ?? classRoles;
        return list(Reflect.getMetadata(PATH_METADATA, controller)).flatMap((base) =>
          list(Reflect.getMetadata(PATH_METADATA, handler)).map((sub) => ({
            route: `${RequestMethod[method]} ${[...base.split("/"), ...sub.split("/")].filter(Boolean).join("/")}`,
            roles,
          })),
        );
      });
    }),
  );
}

describe("admin routes require a staff role", () => {
  const routes = allRoutes();
  const staffOnly = (roles: string[]) => roles.length > 0 && roles.every((role) => role === "admin" || role === "operator");

  it("restricts every route with an admin or operator path segment", () => {
    const admin = routes.filter(({ route }) => /[ /](admin|operator)(\/|$)/.test(route));
    expect(admin.length).toBeGreaterThan(50);
    expect(admin.filter(({ roles }) => !staffOnly(roles)).map(({ route }) => route)).toEqual([]);
  });

  it.each(STAFF_ROUTES_ELSEWHERE)("restricts %s", (route) => {
    const found = routes.find((entry) => entry.route === route);
    expect(found).toBeDefined();
    expect(staffOnly(found!.roles)).toBe(true);
  });
});

describe("GET /admin/access", () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createControllerTestApp(AdminAccessController, []);
  });
  afterAll(async () => {
    await app.close();
  });

  it("answers 401 without a session", () => request(app.getHttpServer()).get("/admin/access").expect(401));

  it.each([["listener", 403], ["artist", 403], ["operator", 204], ["admin", 204]] as const)("answers a %s with %i", (role, status) =>
    request(app.getHttpServer()).get("/admin/access").set("Authorization", `Bearer ${authToken("u-1", role)}`).expect(status),
  );
});
