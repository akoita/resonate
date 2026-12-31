import { backgroundLoopProviders } from "../../config/runtime_mode";
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { CatalogModule } from '../catalog/catalog.module';
import { CreditsModule } from '../credits/credits.module';
import { GenerationController } from './generation.controller';
import { GenerationService } from './generation.service';
import { AdultConfirmationController, AdultConfirmationService } from './adult-confirmation';
import { GenerationProcessor } from './generation.processor';
import { LyriaClient } from './lyria.client';
import { LyriaRealtimeService } from './lyria_realtime.service';
import { SynthIdService } from './synthid.service';
import { SynthIdController } from './synthid.controller';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'generation',
      defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: false,
      },
    }),
    CatalogModule,
    CreditsModule,
  ],
  controllers: [AdultConfirmationController, GenerationController, SynthIdController],
  providers: [GenerationService, AdultConfirmationService, ...backgroundLoopProviders('generationQueueProcessor', [GenerationProcessor]), LyriaClient, LyriaRealtimeService, SynthIdService],
  exports: [GenerationService, LyriaClient, LyriaRealtimeService, SynthIdService],
})
export class GenerationModule {}

