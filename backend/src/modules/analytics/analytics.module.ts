import { ARTIST_SHOW_INTEREST_SOURCE, PrismaArtistShowInterestSource } from "./analytics_show_interest";
import { Module } from "@nestjs/common";
import { AnalyticsController } from "./analytics.controller";
import { AnalyticsIngestService } from "./analytics_ingest.service";
import { AnalyticsService } from "./analytics.service";
import { ArtistVoiceCatalogSource } from "./analytics_artist_voice";
import { AssistantQualitySource } from "./analytics_assistants";
import { PlayPayoutTotalsService } from "./play_payout_totals";
import { AnalyticsAuthorizationService } from "./analytics_authorization.service";
import { AnalyticsConsentService } from "./analytics_consent.service";
import { AnalyticsInstrumentationService } from "./analytics_instrumentation.service";
import { AnalyticsGovernanceService } from "./analytics_governance.service";
import { ANALYTICS_EVENT_STORE, PrismaAnalyticsEventStore } from "./analytics_event_store";
import { AnalyticsWarehouseExportService } from "./analytics_warehouse";
import { ANALYTICS_REPORT_SOURCE, analyticsReportSourceFromEnv } from "./analytics_bigquery_report";
import {
  ANALYTICS_WAREHOUSE_TARGET,
  AnalyticsWarehouseLoaderService,
  analyticsWarehouseTargetFromEnv,
} from "./analytics_warehouse_loader";
import {
  ANALYTICS_WAREHOUSE_GOVERNANCE,
  analyticsWarehouseGovernanceFromEnv,
} from "./analytics_warehouse_governance";
import { ANALYTICS_EVENT_PUBLISHER, analyticsEventPublisherFromEnv } from "./analytics_event_publisher";
import { AnalyticsDomainEventBridgeService } from "./analytics_domain_event_bridge.service";
import { AnalyticsCatalogMetadataService } from "./analytics_catalog_metadata.service";
import { AnalyticsDiscoveryMetadataService } from "./analytics_discovery_metadata.service";
import { AnalyticsPipelineObservabilityService } from "./analytics_observability.service";
import { AccountStandingModule } from "../accounts/account_standing.module";
import { SharedModule } from "../shared/shared.module";
import { AgentsModule } from "../agents/agents.module";
import { DiscoveryJournalModule } from "../discovery_journal/discovery_journal.module";
import { DiscoveryJournalService } from "../discovery_journal/discovery_journal.service";
import { RESONANT_DISCOVERY_SOURCE } from "./analytics_resonant_discovery";
import { SceneScoutModule } from "../scene_scout/scene_scout.module";
import { SceneScoutEntitlementsService } from "../scene_scout/scene_scout.service";
import { FirstListenerModule } from "../recommendations/first_listener.module";
import { FirstListenerReceptionService } from "../recommendations/first_listener_reception.service";
import { FIRST_LISTENER_RECEPTION_SOURCE, entitledFirstListenerReceptionSource } from "./analytics_first_listener";
import { ARTIST_NET_RECEIVED_SOURCE, PrismaArtistNetReceivedSource } from "./analytics_net_received";
import { ARTIST_REMIX_APPROVAL_SOURCE, PrismaArtistRemixApprovalSource } from "./analytics_remix_approvals";

@Module({
  imports: [SharedModule, AccountStandingModule, AgentsModule, DiscoveryJournalModule, SceneScoutModule, FirstListenerModule],
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    ArtistVoiceCatalogSource,
    AssistantQualitySource,
    PlayPayoutTotalsService,
    {
      provide: FIRST_LISTENER_RECEPTION_SOURCE,
      useFactory: entitledFirstListenerReceptionSource,
      inject: [FirstListenerReceptionService, SceneScoutEntitlementsService],
    },
    {
      // #2686: Shows "I would come" counts in artist analytics.
      provide: ARTIST_SHOW_INTEREST_SOURCE,
      useClass: PrismaArtistShowInterestSource,
    },
    {
      // #2172: net received per marketplace sale, beside the gross settled figure.
      provide: ARTIST_NET_RECEIVED_SOURCE,
      useClass: PrismaArtistNetReceivedSource,
    },
    {
      // #1121: remix versions waiting for the artist's approval (#2682).
      provide: ARTIST_REMIX_APPROVAL_SOURCE,
      useClass: PrismaArtistRemixApprovalSource,
    },
    AnalyticsAuthorizationService,
    AnalyticsConsentService,
    AnalyticsIngestService,
    AnalyticsInstrumentationService,
    AnalyticsDomainEventBridgeService,
    AnalyticsCatalogMetadataService,
    AnalyticsDiscoveryMetadataService,
    AnalyticsPipelineObservabilityService,
    AnalyticsGovernanceService,
    AnalyticsWarehouseExportService,
    AnalyticsWarehouseLoaderService,
    PrismaAnalyticsEventStore,
    {
      provide: ANALYTICS_EVENT_STORE,
      useExisting: PrismaAnalyticsEventStore,
    },
    {
      provide: ANALYTICS_EVENT_PUBLISHER,
      useFactory: analyticsEventPublisherFromEnv,
    },
    {
      // #1455: aggregate-only resonant discovery counts for the quality dashboard.
      provide: RESONANT_DISCOVERY_SOURCE,
      useExisting: DiscoveryJournalService,
    },
    {
      provide: ANALYTICS_REPORT_SOURCE,
      useFactory: analyticsReportSourceFromEnv,
    },
    {
      provide: ANALYTICS_WAREHOUSE_TARGET,
      useFactory: analyticsWarehouseTargetFromEnv,
    },
    {
      provide: ANALYTICS_WAREHOUSE_GOVERNANCE,
      useFactory: analyticsWarehouseGovernanceFromEnv,
    },
  ],
  exports: [
    AnalyticsIngestService,
    AnalyticsAuthorizationService,
    AnalyticsConsentService,
    AnalyticsInstrumentationService,
    AnalyticsDomainEventBridgeService,
    AnalyticsCatalogMetadataService,
    AnalyticsPipelineObservabilityService,
    AnalyticsGovernanceService,
    AnalyticsWarehouseExportService,
    AnalyticsWarehouseLoaderService,
  ],
})
export class AnalyticsModule {}
