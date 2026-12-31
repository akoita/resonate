import { Module } from "@nestjs/common";
import { ListeningRecentController } from "./listening_recent.controller";
import { ListeningRecentPagesService } from "./listening_recent_pages.service";
import { ListeningRecentService } from "./listening_recent.service";
import { ListeningStatsController } from "./listening_stats.controller";
import { ListeningStatsService } from "./listening_stats.service";
import { YearRecapController } from "./year_recap.controller";
import { YearRecapService } from "./year_recap.service";

/**
 * The listener's own listening: stats ("Your listening") and recent plays
 * (Home's "Jump back in") and the year in review (Resonance), all computed
 * on read.
 */
@Module({
  controllers: [ListeningStatsController, ListeningRecentController, YearRecapController],
  providers: [ListeningStatsService, ListeningRecentService, ListeningRecentPagesService, YearRecapService],
  // The assistant tools read the same stats and year in review (listening:read).
  exports: [ListeningStatsService, YearRecapService],
})
export class ListeningStatsModule {}
