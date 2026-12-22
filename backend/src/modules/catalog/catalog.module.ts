import { Module } from "@nestjs/common";
import { CatalogController } from "./catalog.controller";
import { CatalogService } from "./catalog.service";
import { DiscoveryPopularityService } from "./discovery-popularity.service";
import { StreamRenditionService } from "./stream_rendition.service";
import { StemLoudnessController } from "./stem_loudness.controller";
import { StemLoudnessService } from "./stem_loudness.service";
import { StreamRenditionAdminController } from "./stream_rendition.controller";
import { TrackArtistIntroController } from "./track_artist_intro.controller";
import { TrackArtistIntroService } from "./track_artist_intro.service";
import { EncryptionModule } from "../encryption/encryption.module";
import { RightsModule } from "../rights/rights.module";

@Module({
  imports: [EncryptionModule, RightsModule],
  controllers: [CatalogController, StreamRenditionAdminController, StemLoudnessController, TrackArtistIntroController],
  providers: [CatalogService, DiscoveryPopularityService, StemLoudnessService, StreamRenditionService, TrackArtistIntroService],
  exports: [CatalogService, DiscoveryPopularityService, StreamRenditionService, TrackArtistIntroService],
})
export class CatalogModule { }
