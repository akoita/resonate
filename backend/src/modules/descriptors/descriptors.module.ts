import { Module } from "@nestjs/common";
import { DescriptorCoverageService } from "./descriptor_coverage.service";
import { TrackDescriptorService } from "./track_descriptor.service";

/**
 * Track descriptors (#2240). One instance per process so the
 * `catalog.release_ready` subscription registers exactly once. `EventBus`
 * comes from the global `SharedModule`. Imported by `EmbeddingsModule`, which
 * awaits `ensureTracks` before it embeds a release, and by `MaintenanceModule`
 * for the catalog genre coverage report (#2777).
 */
@Module({
  providers: [TrackDescriptorService, DescriptorCoverageService],
  exports: [TrackDescriptorService, DescriptorCoverageService],
})
export class DescriptorsModule {}
