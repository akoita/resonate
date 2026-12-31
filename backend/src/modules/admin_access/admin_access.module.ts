import { Module } from "@nestjs/common";
import { AdminAccessController } from "./admin_access.controller";

/** The role check behind the web app's staff pages. */
@Module({ controllers: [AdminAccessController] })
export class AdminAccessModule {}
