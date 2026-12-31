import { Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { GLOBAL_RATE_LIMIT } from "./shared/rate_limits";
import { createRateLimitStorage } from "./shared/rate_limit_storage";
import { UserAwareThrottlerGuard } from "./shared/user_aware_throttler.guard";
import { ConfigModule } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";
import { SharedModule } from "./shared/shared.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { AgentsModule } from "./agents/agents.module";
import { ArtistModule } from "./artist/artist.module";
import { ArtistFollowModule } from "./artist_follows/artist_follow.module";
import { PlaysModule } from "./plays/plays.module";
import { AuthModule } from "./auth/auth.module";
import { RolesGuard } from "./auth/roles.guard";
import { CatalogModule } from "./catalog/catalog.module";
import { CommunityModule } from "./community/community.module";
import { HealthModule } from "./health/health.module";
import { ProductSurfacesModule } from "./product_surfaces/product_surfaces.module";
import { InvitationsModule } from "./invitations/invitations.module";
import { CatalogAccessModule } from "./catalog_access/catalog_access.module";
import { ParticipationModule } from "./participation/participation.module";
import { IdentityModule } from "./identity/identity.module";
import { IngestionModule } from "./ingestion/ingestion.module";
import { MaintenanceModule } from "./maintenance/maintenance.module";
import { PaymentsModule } from "./payments/payments.module";
import { FeeSponsorshipModule } from "./fee_sponsorship/fee_sponsorship.module";
import { RecommendationsModule } from "./recommendations/recommendations.module";
import { CratesModule } from "./crates/crates.module";
import { RemixModule } from "./remix/remix.module";
import { SessionsModule } from "./sessions/sessions.module";
import { PlaylistModule } from "./playlist/playlist.module";
import { StorageModule } from "./storage/storage.module";
import { EncryptionModule } from "./encryption/encryption.module";
import { ContractsModule } from "./contracts/contracts.module";
import { StemPricingModule } from "./pricing/stem-pricing.module";
import { LibraryModule } from "./library/library.module";
import { GenerationModule } from "./generation/generation.module";
import { WebAuthnModule } from "./webauthn/webauthn.module";
import { X402Module } from "./x402/x402.module";
import { FingerprintModule } from "./fingerprint/fingerprint.module";
import { DmcaModule } from "./dmca/dmca.module";
import { SupportModule } from "./support/support.module";
import { LicenseRequestModule } from "./license_requests/license-request.module";
import { PreviewMeasuresModule } from "./preview_measures/preview_measures.module";
import { SearchModule } from "./search/search.module";
import { CompositionModule } from "./composition/composition.module";
import { TrustModule } from "./trust/trust.module";
import { PayeeVerificationModule } from "./payee_verification/payee_verification.module";
import { NotificationModule } from "./notifications/notification.module";
import { EmailModule } from "./email/email.module";
import { StorefrontModule } from "./storefront/storefront.module";
import { OpenApiModule } from "./openapi/openapi.module";
import { McpModule } from "./mcp/mcp.module";
import { ShowsModule } from "./shows/shows.module";
import { CreditsModule } from "./credits/credits.module";
import { UsageModule } from "./usage/usage.module";
import { EntitlementsModule } from "./entitlements/entitlements.module";
import { BillingModule } from "./billing/billing.module";
import { PunchlineModule } from "./punchline/punchline.module";
import { PurchaseConsentModule } from "./purchase_consent/purchase_consent.module";
import { PrivacyModule } from "./privacy/privacy.module";
import { ManagementModule } from "./management/management.module";
import { DiscoveryJournalModule } from "./discovery_journal/discovery_journal.module";
import { ListeningStatsModule } from "./listening_stats/listening_stats.module";
import { AccountsModule } from "./accounts/accounts.module";
import { AccountStatusInterceptor } from "./accounts/account_status.interceptor";
import { UserActivityInterceptor } from "./accounts/user_activity.interceptor";
import { UserActivityModule } from "./accounts/user_activity.module";
import { AdminAccessModule } from "./admin_access/admin_access.module";
import { AdminUsersModule } from "./admin_users/admin_users.module";
import { AdminAgentSessionsModule } from "./admin_agent_sessions/admin_agent_sessions.module";
import { AdminAuditModule } from "./admin_audit/admin_audit.module";
import { AdminStepUpGuard } from "./admin_step_up/admin_step_up.guard";
import { AdminStepUpModule } from "./admin_step_up/admin_step_up.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST || "localhost",
        port: parseInt(process.env.REDIS_PORT || "6379"),
      },
    }),
    SharedModule,
    // Counts live in Redis when it is configured, so a limit holds across
    // instances (RATE_LIMIT_STORE; see shared/rate_limit_storage.ts).
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [GLOBAL_RATE_LIMIT],
        storage: createRateLimitStorage(),
      }),
    }),
    HealthModule,
    ProductSurfacesModule,
    InvitationsModule,
    CatalogAccessModule,
    ParticipationModule,
    AuthModule,
    IdentityModule,
    AgentsModule,
    ArtistModule,
    ArtistFollowModule,
    PlaysModule,
    IngestionModule,
    CatalogModule,
    CommunityModule,
    SessionsModule,
    PaymentsModule,
    FeeSponsorshipModule,
    RecommendationsModule,
    RemixModule,
    AnalyticsModule,
    MaintenanceModule,
    PlaylistModule,
    LibraryModule,
    StorageModule,
    EncryptionModule,
    ContractsModule,
    StemPricingModule,
    GenerationModule,
    WebAuthnModule,
    X402Module,
    FingerprintModule,
    DmcaModule,
    SupportModule,
    LicenseRequestModule,
    PreviewMeasuresModule,
    SearchModule,
    CompositionModule,
    TrustModule,
    PayeeVerificationModule,
    NotificationModule,
    EmailModule,
    StorefrontModule,
    OpenApiModule,
    McpModule,
    ShowsModule,
    CreditsModule,
    UsageModule,
    EntitlementsModule,
    BillingModule,
    PunchlineModule,
    PurchaseConsentModule,
    PrivacyModule,
    ManagementModule,
    DiscoveryJournalModule,
    ListeningStatsModule,
    CratesModule,
    AccountsModule,
    UserActivityModule,
    AdminAccessModule,
    AdminUsersModule,
    AdminAgentSessionsModule,
    AdminAuditModule,
    AdminStepUpModule,
  ],
  providers: [
    // Verifies a bearer token before picking a tracker, so per-user limits
    // count per person rather than per address.
    { provide: APP_GUARD, useClass: UserAwareThrottlerGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // After RolesGuard: enforces @RequireStepUp() on destructive admin routes (#2173).
    { provide: APP_GUARD, useClass: AdminStepUpGuard },
    // #2147: refuses mutating requests from suspended/closed accounts. An
    // interceptor, not a guard, so it runs after the route's AuthGuard has set req.user.
    { provide: APP_INTERCEPTOR, useClass: AccountStatusInterceptor },
    // #2166: bounded "last active" stamp for any authenticated request.
    { provide: APP_INTERCEPTOR, useClass: UserActivityInterceptor },
  ],
})
export class AppModule { }
