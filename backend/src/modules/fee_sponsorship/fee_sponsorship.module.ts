import { Module } from "@nestjs/common";
import { AccountStandingModule } from "../accounts/account_standing.module";
import { PaymentsModule } from "../payments/payments.module";
import { AccountNonceReader } from "./account_nonce_reader";
import { FeeSponsorshipController } from "./fee_sponsorship.controller";
import { FeeSponsorshipService, SPONSORED_FEE_LEDGER } from "./fee_sponsorship.service";
import { createSponsoredFeeLedger } from "./fee_sponsorship_ledger";
import { SponsoredAccountDirectory } from "./sponsored_account_directory";

@Module({
  imports: [PaymentsModule, AccountStandingModule],
  controllers: [FeeSponsorshipController],
  providers: [
    FeeSponsorshipService,
    SponsoredAccountDirectory,
    AccountNonceReader,
    { provide: SPONSORED_FEE_LEDGER, useFactory: () => createSponsoredFeeLedger() },
  ],
})
export class FeeSponsorshipModule {}
