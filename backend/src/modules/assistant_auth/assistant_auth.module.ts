import { Module } from "@nestjs/common";
import { AssistantAuthController, AssistantResourceMetadataController } from "./assistant_auth.controller";
import { AssistantOAuthService } from "./assistant_oauth.service";
import { AssistantTasteService } from "./assistant_taste.service";
import { AdminAssistantsController } from "./admin_assistants.controller";
import { AdminAssistantsService } from "./admin_assistants.service";
import { RecommendationsModule } from "../recommendations/recommendations.module";
import { DiscoveryJournalModule } from "../discovery_journal/discovery_journal.module";

/** Assistant sign-in (#2807, ADR-TE-9). */
@Module({
  // The taste summary (#2810) reads taste memory and the discovery journal.
  imports: [RecommendationsModule, DiscoveryJournalModule],
  controllers: [AssistantAuthController, AssistantResourceMetadataController, AdminAssistantsController],
  providers: [AssistantOAuthService, AssistantTasteService, AdminAssistantsService],
  exports: [AssistantOAuthService, AssistantTasteService],
})
export class AssistantAuthModule {}
