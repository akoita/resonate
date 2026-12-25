import { Module } from "@nestjs/common";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";
import { AlbumLookupService } from "./album_lookup.service";
import { CatalogMatchesService } from "./catalog_matches.service";
import { PersonalUploadController } from "./personal_upload.controller";
import { PersonalUploadLinkService } from "./personal_upload_link.service";
import { PersonalUploadService } from "./personal_upload.service";

@Module({
    controllers: [LibraryController, PersonalUploadController],
    providers: [LibraryService, AlbumLookupService, CatalogMatchesService, PersonalUploadLinkService, PersonalUploadService],
    exports: [LibraryService],
})
export class LibraryModule {}
