import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NotificationModule } from "../notifications/notification.module";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AdminCatalogAccessController, CatalogAccessController } from "./catalog_access.controller";
import { CatalogAccessService } from "./catalog_access.service";
import { CatalogScopeInterceptor } from "./catalog_scope.interceptor";

@Module({
  imports: [ConfigModule, NotificationModule],
  controllers: [CatalogAccessController, AdminCatalogAccessController],
  providers: [CatalogAccessService, { provide: APP_INTERCEPTOR, useClass: CatalogScopeInterceptor }],
  exports: [CatalogAccessService],
})
export class CatalogAccessModule {}
