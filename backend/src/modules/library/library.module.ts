import { Module } from "@nestjs/common";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";
import { AlbumLookupService } from "./album_lookup.service";
import { CatalogMatchesService } from "./catalog_matches.service";
import { PersonalUploadController } from "./personal_upload.controller";
import { PersonalUploadLinkService } from "./personal_upload_link.service";
import { PersonalUploadAdminController } from "./personal_upload_admin.controller";
import { PersonalUploadAdminService } from "./personal_upload_admin.service";
import { PersonalUploadService } from "./personal_upload.service";
import { LibraryArtistPictureController } from "./library_artist_picture.controller";
import { LibraryArtistPictureService } from "./library_artist_picture.service";

@Module({
    controllers: [LibraryController, PersonalUploadController, PersonalUploadAdminController, LibraryArtistPictureController],
    providers: [LibraryService, AlbumLookupService, CatalogMatchesService, PersonalUploadLinkService, PersonalUploadService, PersonalUploadAdminService, LibraryArtistPictureService],
    exports: [LibraryService],
})
export class LibraryModule {}
