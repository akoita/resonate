import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { AgentsModule } from "../agents/agents.module";
import { SharedModule } from "../shared/shared.module";
import { SceneScoutModule } from "../scene_scout/scene_scout.module";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";
import { AgentAudioFeatureService } from "../agents/agent_audio_feature.service";
import { DiscoveryPolicyContextService } from "../recommendations/discovery-policy-context.service";
import {
  PLAYBACK_INTENT_CATALOG_RESOLVER,
  PlaybackIntentsService,
  PrismaPlaybackIntentCatalogResolver,
} from "./playback_intents.service";

@Module({
  imports: [SharedModule, IdentityModule, AgentsModule, SceneScoutModule],
  controllers: [SessionsController],
  providers: [
    SessionsService,
    // Stateless readers the live-session steer uses (#2772).
    AgentAudioFeatureService,
    DiscoveryPolicyContextService,
    PrismaPlaybackIntentCatalogResolver,
    PlaybackIntentsService,
    {
      provide: PLAYBACK_INTENT_CATALOG_RESOLVER,
      useExisting: PrismaPlaybackIntentCatalogResolver,
    },
  ],
})
export class SessionsModule {}
