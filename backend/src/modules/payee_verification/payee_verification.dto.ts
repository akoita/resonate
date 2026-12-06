import { IsString, Matches } from "class-validator";

/**
 * `POST /payee-verification/onboarding` (#2895). The country the person lives
 * in, chosen before the provider's form opens (the provider fixes it once the
 * account exists). Ignored when resuming an existing account.
 */
export class StartPayeeOnboardingDto {
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  country!: string;
}
