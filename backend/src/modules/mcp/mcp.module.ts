import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { EncryptionModule } from "../encryption/encryption.module";
import { X402Module } from "../x402/x402.module";
import { PaymentsModule } from "../payments/payments.module";
import { AgentObservabilityService } from "../agents/agent_observability.service";
import { AssistantAuthModule } from "../assistant_auth/assistant_auth.module";
import { McpController } from "./mcp.controller";
import { McpService } from "./mcp.service";
import { McpStemService } from "./mcp-stem.service";

@Module({
  imports: [AssistantAuthModule, CatalogModule, EncryptionModule, X402Module, PaymentsModule],
  controllers: [McpController],
  providers: [McpService, McpStemService, AgentObservabilityService],
})
export class McpModule {}
