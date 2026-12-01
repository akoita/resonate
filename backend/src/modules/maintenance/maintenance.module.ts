import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule } from "@nestjs/config";
import { AnalyticsModule } from "../analytics/analytics.module";
import { BillingCoreModule } from "../billing/billing_core.module";
import { CommunityModule } from "../community/community.module";
import { DescriptorsModule } from "../descriptors/descriptors.module";
import { EmbeddingsModule } from "../embeddings/embeddings.module";
import { IngestionModule } from "../ingestion/ingestion.module";
import { PrivacyModule } from "../privacy/privacy.module";
import { MaintenanceController } from "./maintenance.controller";
import { MaintenanceService } from "./maintenance.service";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST || "localhost",
        port: parseInt(process.env.REDIS_PORT || "6379"),
      },
    }),
    AnalyticsModule,
    CommunityModule,
    IngestionModule,
    // #1452: the track embedding backfill route.
    EmbeddingsModule,
    // #2777: the catalog genre coverage report.
    DescriptorsModule,
    // #1771 slice 3: the due-erasure route's engine. There is no @Cron in this
    // codebase — scheduled work is driven externally by hitting these routes.
    PrivacyModule,
    // #2430: the retention run prunes StripeEvent and retries billing lifecycle steps.
    BillingCoreModule,
  ],
  controllers: [MaintenanceController],
  providers: [MaintenanceService],
})
export class MaintenanceModule {}
