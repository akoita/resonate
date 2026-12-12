import { Module, Global, forwardRef } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { createPublicClient, http, type Chain } from "viem";
import { base, baseSepolia, foundry, sepolia } from "viem/chains";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { UserActivityModule } from "../accounts/user_activity.module";
import { AuditModule } from "../audit/audit.module";
import { NotificationModule } from "../notifications/notification.module";
import { PrivacyModule } from "../privacy/privacy.module";
import { SharedModule } from "../shared/shared.module";
import { AuthController } from "./auth.controller";
import { WelcomeFundsController } from "./welcome_funds.controller";
import { SignInMethodsController } from "./sign_in_methods.controller";
import { AuthNonceService } from "./auth_nonce.service";
import { AuthService } from "./auth.service";
import { AddedPasskeyService } from "./added_passkey.service";
import { EmailSignInSignerService } from "./email_sign_in_signer.service";
import { JwtStrategy } from "./jwt.strategy";
import {
  PrismaSignupFaucetStore,
  SIGNUP_FAUCET_SENDER,
  SIGNUP_FAUCET_STORE,
  SignupFaucetService,
  ViemSignupFaucetSender,
} from "./signup_faucet.service";

function parseChainId(value?: string | null) {
  if (!value?.trim()) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parseCaip2ChainId(value?: string | null) {
  const match = /^eip155:(\d+)$/.exec(value?.trim() ?? "");
  return match ? parseChainId(match[1]) : undefined;
}

function firstConfiguredChainId(config: ConfigService, keys: string[]) {
  for (const key of keys) {
    const chainId = parseChainId(config.get<string>(key));
    if (chainId) return chainId;
  }
  return undefined;
}

function withRpcUrl(chain: Chain, rpcUrl?: string): Chain {
  return rpcUrl
    ? { ...chain, rpcUrls: { default: { http: [rpcUrl] } } }
    : chain;
}

function chainForId(chainId: number, rpcUrl?: string): Chain {
  if (chainId === foundry.id) return withRpcUrl(foundry, rpcUrl);
  if (chainId === sepolia.id) return withRpcUrl(sepolia, rpcUrl);
  if (chainId === baseSepolia.id) return withRpcUrl(baseSepolia, rpcUrl);
  if (chainId === base.id) return withRpcUrl(base, rpcUrl);
  return {
    id: chainId,
    name: `Chain ${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: rpcUrl ? [rpcUrl] : [] } },
  };
}

function getChainFromConfig(config: ConfigService): { chain: Chain; transport: ReturnType<typeof http> } {
  const rpcUrl = config.get<string>("RPC_URL")?.trim();
  const configuredChainId =
    firstConfiguredChainId(config, [
      "AA_CHAIN_ID",
      "CHAIN_ID",
      "PAYMENT_CHAIN_ID",
      "NEXT_PUBLIC_CHAIN_ID",
      "INDEXER_CHAIN_ID",
    ]) ?? parseCaip2ChainId(config.get<string>("X402_NETWORK"));

  if (rpcUrl?.includes("localhost:8545") || rpcUrl?.includes("127.0.0.1:8545")) {
    return {
      chain: chainForId(configuredChainId ?? foundry.id, rpcUrl),
      transport: http(rpcUrl),
    };
  }

  const chain = chainForId(configuredChainId ?? sepolia.id, rpcUrl);
  return {
    chain,
    transport: rpcUrl ? http(rpcUrl) : http(),
  };
}

@Global()
@Module({
  imports: [
    PassportModule.register({ defaultStrategy: "jwt" }),
    AuditModule,
    SharedModule,
    // #2878: a change to an account's sign-in methods sends a notice.
    NotificationModule,
    // #2166: sign-in stamps `lastSignInAt` / `lastActiveAt`.
    UserActivityModule,
    // For `AccountClosureService`: every successful sign-in cancels a scheduled
    // erasure, and with no email channel in this backend (#1777) signing in is
    // the only way a real owner can discover and stop one a stolen token
    // scheduled. `forwardRef` because privacy depends on identity, which
    // depends on auth — the cancel closes that loop deliberately.
    forwardRef(() => PrivacyModule),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>("JWT_SECRET") || "dev-secret";
        if (!config.get<string>("JWT_SECRET") && process.env.NODE_ENV === 'production') {
          throw new Error('JWT_SECRET must be set in production');
        }
        return {
          secret,
          signOptions: { expiresIn: "7d" },
        };
      },
    }),
  ],
  controllers: [AuthController, WelcomeFundsController, SignInMethodsController],
  providers: [
    AuthService,
    EmailSignInSignerService,
    AddedPasskeyService,
    AuthNonceService,
    SignupFaucetService,
    { provide: SIGNUP_FAUCET_STORE, useClass: PrismaSignupFaucetStore },
    { provide: SIGNUP_FAUCET_SENDER, useClass: ViemSignupFaucetSender },
    JwtStrategy,
    {
      provide: "PUBLIC_CLIENT",
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const { chain, transport } = getChainFromConfig(config);
        const rpcUrl = config.get<string>("RPC_URL");
        console.log(`[Auth] PUBLIC_CLIENT chain: ${chain.name} (${chain.id}), RPC: ${rpcUrl || "default"}`);
        return createPublicClient({
          chain,
          transport,
        });
      },
    },
  ],
  exports: [
    AuthService,
    // Exported so the account-closure step-up can rebuild its own challenge
    // from the same nonce store sign-in uses (#1771 slice 3b).
    AuthNonceService,
    "PUBLIC_CLIENT",
    PassportModule,
    JwtStrategy,
    SignupFaucetService,
  ],
})
export class AuthModule { }
