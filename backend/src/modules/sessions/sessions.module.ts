import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { AgentsModule } from "../agents/agents.module";
import { SharedModule } from "../shared/shared.module";
import { SceneScoutModule } from "../scene_scout/scene_scout.module";
import { CatalogModule } from "../catalog/catalog.module";
import { AskDjService } from "./ask_dj.service";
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
  imports: [SharedModule, IdentityModule, AgentsModule, SceneScoutModule, CatalogModule],
  controllers: [SessionsController],
  providers: [
    SessionsService,
    // "Ask the DJ" (#2773): routes a sentence and answers from grounded track facts.
    AskDjService,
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
  // The MCP listener tools (#2808) start plays through the same in-process
  // playback intents the web player polls, so they share this instance.
  exports: [PlaybackIntentsService],
})
export class SessionsModule {}
