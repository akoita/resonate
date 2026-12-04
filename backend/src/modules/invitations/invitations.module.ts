import { Global, Module } from "@nestjs/common";
import { EmailModule } from "../email/email.module";
import { NotificationModule } from "../notifications/notification.module";
import { AdminInvitationsController } from "./admin_invitations.controller";
import { InvitationsController } from "./invitations.controller";
import { InvitationsService } from "./invitations.service";

/** #2662. Global so sign-in and artist onboarding can consult the registration rules. */
@Global()
@Module({
  // The waiting-list confirmation email and the operators' bell notice.
  imports: [EmailModule, NotificationModule],
  controllers: [InvitationsController, AdminInvitationsController],
  providers: [InvitationsService],
  exports: [InvitationsService],
})
export class InvitationsModule {}
