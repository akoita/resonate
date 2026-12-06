import { Module } from "@nestjs/common";
import { createStripeConnectGateway } from "../billing/stripe_gateway";
import { PayeeVerificationConfig } from "./payee_verification_config";
import { PayeeVerificationController, PayeeVerificationWebhookController } from "./payee_verification.controller";
import { PayeeVerificationService, STRIPE_CONNECT_GATEWAY } from "./payee_verification.service";

/** Payee verification through the payment provider (#2895). */
@Module({
  providers: [
    { provide: PayeeVerificationConfig, useFactory: () => new PayeeVerificationConfig() },
    {
      provide: STRIPE_CONNECT_GATEWAY,
      inject: [PayeeVerificationConfig],
      useFactory: (config: PayeeVerificationConfig) =>
        config.isAvailable() ? createStripeConnectGateway(config.secretKey) : null,
    },
    PayeeVerificationService,
  ],
  controllers: [PayeeVerificationController, PayeeVerificationWebhookController],
  exports: [PayeeVerificationService, PayeeVerificationConfig],
})
export class PayeeVerificationModule {}
