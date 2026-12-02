import { Module } from "@nestjs/common";
import { AssistantAuthController, AssistantResourceMetadataController } from "./assistant_auth.controller";
import { AssistantOAuthService } from "./assistant_oauth.service";

/** Assistant sign-in (#2807, ADR-TE-9). */
@Module({
  controllers: [AssistantAuthController, AssistantResourceMetadataController],
  providers: [AssistantOAuthService],
  exports: [AssistantOAuthService],
})
export class AssistantAuthModule {}
