import { Module } from "@nestjs/common";
import { NotificationModule } from "../notifications/notification.module";
import { LicenseRequestController } from "./license-request.controller";
import { LicenseRequestService } from "./license-request.service";

/** "Ask the artist" requests for uses with no fixed price (#3133). */
@Module({
  // NotificationModule: the notice to the artist and the answer to the asker.
  imports: [NotificationModule],
  controllers: [LicenseRequestController],
  providers: [LicenseRequestService],
})
export class LicenseRequestModule {}
