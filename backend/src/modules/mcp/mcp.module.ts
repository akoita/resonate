import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { EncryptionModule } from "../encryption/encryption.module";
import { X402Module } from "../x402/x402.module";
import { PaymentsModule } from "../payments/payments.module";
import { AgentObservabilityService } from "../agents/agent_observability.service";
import { AssistantAuthModule } from "../assistant_auth/assistant_auth.module";
import { McpController } from "./mcp.controller";
import { McpService } from "./mcp.service";
import { McpStemService } from "./mcp-stem.service";
import { McpListenerToolsService } from "./mcp-listener-tools.service";
import { FocusSessionsService } from "./focus_sessions.service";
import { FocusSessionsController } from "./focus_sessions.controller";
import { LibraryModule } from "../library/library.module";
import { ArtistFollowModule } from "../artist_follows/artist_follow.module";
import { PlaylistModule } from "../playlist/playlist.module";
import { SessionsModule } from "../sessions/sessions.module";
import { CatalogAccessModule } from "../catalog_access/catalog_access.module";
import { AnalyticsModule } from "../analytics/analytics.module";
import { ListeningStatsModule } from "../listening_stats/listening_stats.module";

@Module({
  imports: [
    AssistantAuthModule,
    CatalogAccessModule,
    CatalogModule,
    EncryptionModule,
    X402Module,
    PaymentsModule,
    // Listener tools (#2808) reuse the web routes' services.
    LibraryModule,
    ArtistFollowModule,
    PlaylistModule,
    SessionsModule,
    // The in-chat player reports plays as the web player does.
    AnalyticsModule,
    ListeningStatsModule,
  ],
  controllers: [McpController, FocusSessionsController],
  providers: [McpService, McpStemService, McpListenerToolsService, FocusSessionsService, AgentObservabilityService],
})
export class McpModule {}
