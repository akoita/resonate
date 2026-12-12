import type { PrismaClient } from "@prisma/client";
import { catalogScopeExtension } from "./catalog_scope";
import { createPrismaClient } from "./prisma_client";

/** The client without request scoping. Only for code that must see the whole catalog whatever the caller. */
export const basePrisma = createPrismaClient();

/**
 * The shared client. Reads of catalog content made while serving a request are
 * narrowed to what the caller may see (#2836, see `catalog_scope.ts`); outside
 * a request it behaves exactly like `basePrisma`. Typed as `PrismaClient`
 * because the extension only rewrites query arguments.
 */
export const prisma = basePrisma.$extends(catalogScopeExtension) as unknown as PrismaClient;
