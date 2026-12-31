SEPOLIA_RPC_URL ?= https://sepolia.drpc.org
BASE_SEPOLIA_RPC_URL ?= https://sepolia.base.org
NEXT_PUBLIC_CHAIN_ID ?= 11155111
BROADCAST_FILE ?= contracts/broadcast/DeployProtocol.s.sol/84532/run-latest.json
RESONATE_IAC_REPO ?= https://github.com/akoita/resonate-iac
LOCAL_INFRA_COMPOSE_FILE ?= docker/docker-compose.local.yml
AA_INFRA_COMPOSE_FILE ?= docker/docker-compose.aa.yml
AA_BUNDLER_PORT ?= 4337
DEMUCS_IMAGE_NAME ?= resonate-demucs:cpu
DEMUCS_GPU_IMAGE_NAME ?= resonate-demucs:gpu
DEMUCS_CONTAINER_NAME ?= resonate-demucs-local
DEMUCS_OUTPUT_DIR ?= $(CURDIR)/backend/uploads/stems

define moved_to_resonate_iac
	@echo "This target moved to $(RESONATE_IAC_REPO)."
	@echo "Start or deploy infrastructure from resonate-iac, then return to this repo for app-local commands."
	@exit 1
endef

dev-up:
	docker compose -f $(LOCAL_INFRA_COMPOSE_FILE) up -d
	@echo "Waiting for Postgres on localhost:5432..."
	@until nc -z localhost 5432 >/dev/null 2>&1; do sleep 1; done
	@echo "Checking Postgres pgvector extension availability..."
	@available="$$(docker compose -f $(LOCAL_INFRA_COMPOSE_FILE) exec -T postgres psql -U resonate -d resonate -tAc "SELECT 1 FROM pg_available_extensions WHERE name = 'vector';" 2>/dev/null | tr -d '[:space:]')"; \
	if [ "$$available" != "1" ]; then \
		echo "❌ Postgres is running, but the pgvector extension is not available."; \
		echo "Run 'make dev-down && make dev-up' so Docker recreates Postgres with the pgvector image."; \
		exit 1; \
	fi
	@echo "Waiting for PubSub emulator on localhost:8085..."
	@until nc -z localhost 8085 >/dev/null 2>&1; do sleep 1; done
	@$(MAKE) pubsub-init
	@echo "✅ Local infra is ready: Postgres, Redis, PubSub emulator"

dev-up-build:
	docker compose -f $(LOCAL_INFRA_COMPOSE_FILE) up -d --build
	@echo "Waiting for Postgres on localhost:5432..."
	@until nc -z localhost 5432 >/dev/null 2>&1; do sleep 1; done
	@echo "Checking Postgres pgvector extension availability..."
	@available="$$(docker compose -f $(LOCAL_INFRA_COMPOSE_FILE) exec -T postgres psql -U resonate -d resonate -tAc "SELECT 1 FROM pg_available_extensions WHERE name = 'vector';" 2>/dev/null | tr -d '[:space:]')"; \
	if [ "$$available" != "1" ]; then \
		echo "❌ Postgres is running, but the pgvector extension is not available."; \
		echo "Run 'make dev-down && make dev-up' so Docker recreates Postgres with the pgvector image."; \
		exit 1; \
	fi
	@echo "Waiting for PubSub emulator on localhost:8085..."
	@until nc -z localhost 8085 >/dev/null 2>&1; do sleep 1; done
	@$(MAKE) pubsub-init
	@echo "✅ Local infra is ready: Postgres, Redis, PubSub emulator"

dev-down:
	-$(MAKE) worker-down
	docker compose -f $(LOCAL_INFRA_COMPOSE_FILE) down

# ============================================
# Docker Production Builds
# ============================================

# Build backend + web Docker images
docker-build:
	docker build -t resonate-backend ./backend
	docker build -t resonate-web ./web

# Build for cloud deployment (passes NEXT_PUBLIC_* compile-time vars to frontend)
# Usage: make docker-build-cloud NEXT_PUBLIC_API_URL=https://... NEXT_PUBLIC_ZERODEV_PROJECT_ID=...
docker-build-cloud:
	docker build -t resonate-backend ./backend
	docker build -t resonate-web \
		--build-arg NEXT_PUBLIC_API_URL=$(NEXT_PUBLIC_API_URL) \
		--build-arg NEXT_PUBLIC_ZERODEV_PROJECT_ID=$(NEXT_PUBLIC_ZERODEV_PROJECT_ID) \
		--build-arg NEXT_PUBLIC_CHAIN_ID=$(NEXT_PUBLIC_CHAIN_ID) \
		--build-arg NEXT_PUBLIC_STEM_NFT_ADDRESS=$(NEXT_PUBLIC_STEM_NFT_ADDRESS) \
		--build-arg NEXT_PUBLIC_MARKETPLACE_ADDRESS=$(NEXT_PUBLIC_MARKETPLACE_ADDRESS) \
		--build-arg NEXT_PUBLIC_CONTENT_PROTECTION_ADDRESS=$(NEXT_PUBLIC_CONTENT_PROTECTION_ADDRESS) \
		--build-arg NEXT_PUBLIC_DISPUTE_RESOLUTION_ADDRESS=$(NEXT_PUBLIC_DISPUTE_RESOLUTION_ADDRESS) \
		--build-arg NEXT_PUBLIC_CURATION_REWARDS_ADDRESS=$(NEXT_PUBLIC_CURATION_REWARDS_ADDRESS) \
		--build-arg NEXT_PUBLIC_SHOW_CAMPAIGN_ESCROW_ADDRESS=$(NEXT_PUBLIC_SHOW_CAMPAIGN_ESCROW_ADDRESS) \
		--build-arg NEXT_PUBLIC_AA_BUNDLER=$(NEXT_PUBLIC_AA_BUNDLER) \
		./web

deploy-backend:
	$(moved_to_resonate_iac)

deploy-frontend:
	$(moved_to_resonate_iac)

deploy-demucs:
	$(moved_to_resonate_iac)

deploy-all: deploy-backend deploy-frontend deploy-demucs

# Refresh the sample Show campaigns (idempotent). Seeded hero/gallery images
# live in storage and only change when the seed runs again — run this after a
# backend deploy whenever the Show fixtures (images/bios) change.
#
# Local / any context that already has DB + storage env (DATABASE_URL,
# STORAGE_PROVIDER, creds). Refuses shared envs unless ALLOW_SAMPLE_SHOW_FIXTURES=true.
seed-shows:
	cd backend && ALLOW_SAMPLE_SHOW_FIXTURES=true npm run fixtures:shows

# Operator generation-credit grant (#1334). Top up any account's credit balance
# in one command — the operator ergonomics behind the operator-only
# POST /credits/grant. Runs against whatever DATABASE_URL is in the env.
#   make grant-credits USER=<userId> AMOUNT=<cents> [REASON=<text>]
# AMOUNT is USD cents (100 = $1.00). Also seeds new users automatically via the
# GENERATION_CREDITS_SIGNUP_STARTER_CENTS starter allowance; use this for
# top-ups beyond that free tier.
grant-credits:
	@test -n "$(USER)" || (echo "USER is required: make grant-credits USER=<userId> AMOUNT=<cents> [REASON=<text>]" && exit 2)
	@test -n "$(AMOUNT)" || (echo "AMOUNT (cents) is required: make grant-credits USER=<userId> AMOUNT=<cents> [REASON=<text>]" && exit 2)
	cd backend && npm run credits:grant -- --user "$(USER)" --amount "$(AMOUNT)" $(if $(REASON),--reason "$(REASON)",)

# Refresh the sample Show campaigns on a DEPLOYED env via a one-off Cloud Run Job
# built from the deployed backend image. Supply GCP_PROJECT, GCP_REGION,
# BACKEND_IMAGE, SHOWS_SEED_JOB, SHOWS_SEED_SECRETS (see the script header and
# docs/deployment/seed-sample-shows.md).
seed-shows-remote:
	./scripts/deploy/seed-sample-shows.sh

# Start production-like stack (backend + web + postgres + redis)
docker-up:
	$(moved_to_resonate_iac)

# Stop production stack
docker-down:
	$(moved_to_resonate_iac)

# ============================================
# Testnet Contract Deployment
# ============================================

deploy-sepolia:
	SEPOLIA_RPC_URL="$(SEPOLIA_RPC_URL)" ./contracts/scripts/deploy-sepolia.sh

deploy-base-sepolia:
	BASE_SEPOLIA_RPC_URL="$(BASE_SEPOLIA_RPC_URL)" ./contracts/scripts/deploy-base-sepolia.sh

deploy-show-campaign-escrow:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	if [ -z "$${EXPECTED_CHAIN_ID:-}" ]; then \
		echo "EXPECTED_CHAIN_ID is required for a shared-network ShowCampaignEscrow deployment"; \
		exit 1; \
	fi; \
	actual_chain_id="$$(cast chain-id --rpc-url "$$rpc_url")"; \
	if [ "$$actual_chain_id" != "$$EXPECTED_CHAIN_ID" ]; then \
		echo "RPC resolved chain $$actual_chain_id; expected $$EXPECTED_CHAIN_ID"; \
		exit 1; \
	fi; \
	(cd contracts && forge script script/DeployShowCampaignEscrow.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	CHAIN_ID="$$actual_chain_id" RPC_URL="$$rpc_url" ./contracts/scripts/write-show-campaign-escrow-handoff.sh

preflight-revenue-escrow:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ] || [ -z "$${EXPECTED_CHAIN_ID:-}" ]; then \
		echo "PRIVATE_KEY, RPC_URL, and EXPECTED_CHAIN_ID are required"; exit 1; \
	fi
	@deployer="$$(cast wallet address "$${PRIVATE_KEY}")"; \
	actual_chain_id="$$(cast chain-id --rpc-url "$${RPC_URL}")"; \
	if [ "$$actual_chain_id" != "$${EXPECTED_CHAIN_ID}" ]; then echo "RPC resolved chain $$actual_chain_id; expected $${EXPECTED_CHAIN_ID}"; exit 1; fi; \
	if [ -z "$${REVENUE_ESCROW_OWNER:-}" ] || [ -z "$${REVENUE_ESCROW_GUARDIAN:-}" ]; then \
		echo "REVENUE_ESCROW_OWNER and REVENUE_ESCROW_GUARDIAN are required"; exit 1; \
	fi; \
	if [ "$$(printf '%s' "$${REVENUE_ESCROW_OWNER}" | tr '[:upper:]' '[:lower:]')" = "$$(printf '%s' "$${REVENUE_ESCROW_GUARDIAN}" | tr '[:upper:]' '[:lower:]')" ] || \
	   [ "$$(printf '%s' "$$deployer" | tr '[:upper:]' '[:lower:]')" = "$$(printf '%s' "$${REVENUE_ESCROW_GUARDIAN}" | tr '[:upper:]' '[:lower:]')" ]; then \
		echo "REVENUE_ESCROW_GUARDIAN must be independent from owner and deployer"; exit 1; \
	fi; \
	delay="$${REVENUE_ESCROW_TIMELOCK_MIN_DELAY:-172800}"; \
	if ! printf '%s' "$$delay" | grep -Eq '^[0-9]+$$' || [ "$$delay" -lt 172800 ]; then \
		echo "REVENUE_ESCROW_TIMELOCK_MIN_DELAY must be at least 172800 seconds"; exit 1; \
	fi; \
	echo "RevenueEscrow preflight passed for deployer $$deployer on chain $$actual_chain_id"

deploy-revenue-escrow: preflight-revenue-escrow
	@cd contracts && forge script script/DeployRevenueEscrow.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow
	@CHAIN_ID="$${EXPECTED_CHAIN_ID}" RPC_URL="$${RPC_URL}" ./contracts/scripts/write-revenue-escrow-handoff.sh

pause-revenue-escrow:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ]; then echo "PRIVATE_KEY and RPC_URL are required"; exit 1; fi
	@cd contracts && forge script script/SetRevenueEscrowPaused.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

schedule-revenue-escrow-upgrade:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ]; then echo "PRIVATE_KEY and RPC_URL are required"; exit 1; fi
	@cd contracts && UPGRADE_ACTION=schedule forge script script/UpgradeRevenueEscrow.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

execute-revenue-escrow-upgrade:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ] || [ -z "$${NEW_IMPLEMENTATION:-}" ]; then echo "PRIVATE_KEY, RPC_URL, and NEW_IMPLEMENTATION are required"; exit 1; fi
	@cd contracts && UPGRADE_ACTION=execute forge script script/UpgradeRevenueEscrow.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

smoke-revenue-escrow:
	@if [ -z "$${RPC_URL:-}" ]; then echo "RPC_URL is required"; exit 1; fi
	@cd contracts && forge script script/SmokeRevenueEscrow.s.sol --rpc-url "$${RPC_URL}"

verify-revenue-escrow-sourcify:
	@BROADCAST_FILE="$${BROADCAST_FILE:-contracts/broadcast/DeployRevenueEscrow.s.sol/84532/run-latest.json}" ./contracts/scripts/verify-base-sepolia-sourcify.sh

verify-content-protection-sourcify:
	@BROADCAST_FILE="$${BROADCAST_FILE:-contracts/broadcast/DeployContentProtection.s.sol/84532/run-latest.json}" VERIFY_ONLY= ./contracts/scripts/verify-base-sepolia-sourcify.sh

verify-dispute-stack-sourcify:
	@BROADCAST_FILE="$${BROADCAST_FILE:-contracts/broadcast/DeployDisputeStack.s.sol/84532/run-latest.json}" VERIFY_ONLY= ./contracts/scripts/verify-base-sepolia-sourcify.sh

summary-revenue-escrow-artifacts:
	@record="contracts/deployments/revenue-escrow.$${DEPLOYMENT_NETWORK:-base-sepolia}.json"; \
	if [ ! -f "$$record" ]; then echo "RevenueEscrow deployment record not found: $$record"; exit 1; fi; \
	jq '{network,chainId,contracts,governance,deployment,abi}' "$$record"

preflight-stem-marketplace:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ] || [ -z "$${EXPECTED_CHAIN_ID:-}" ]; then \
		echo "PRIVATE_KEY, RPC_URL, and EXPECTED_CHAIN_ID are required"; exit 1; \
	fi
	@deployer="$$(cast wallet address "$${PRIVATE_KEY}")"; \
	actual_chain_id="$$(cast chain-id --rpc-url "$${RPC_URL}")"; \
	if [ "$$actual_chain_id" != "$${EXPECTED_CHAIN_ID}" ]; then echo "RPC resolved chain $$actual_chain_id; expected $${EXPECTED_CHAIN_ID}"; exit 1; fi; \
	for name in MARKETPLACE_OWNER MARKETPLACE_GUARDIAN STEM_NFT_ADDRESS PAYMENT_ASSET_REGISTRY_ADDRESS FEE_RECIPIENT; do \
		eval "value=\$${$$name:-}"; if [ -z "$$value" ]; then echo "$$name is required"; exit 1; fi; \
	done; \
	if [ -z "$${CONTENT_PROTECTION_ADDRESS:-$${CONTENT_PROTECTION_PROXY:-}}" ]; then echo "CONTENT_PROTECTION_ADDRESS or CONTENT_PROTECTION_PROXY is required"; exit 1; fi; \
	if [ "$$(printf '%s' "$${MARKETPLACE_OWNER}" | tr '[:upper:]' '[:lower:]')" = "$$(printf '%s' "$${MARKETPLACE_GUARDIAN}" | tr '[:upper:]' '[:lower:]')" ] || \
	   [ "$$(printf '%s' "$$deployer" | tr '[:upper:]' '[:lower:]')" = "$$(printf '%s' "$${MARKETPLACE_GUARDIAN}" | tr '[:upper:]' '[:lower:]')" ]; then \
		echo "MARKETPLACE_GUARDIAN must be independent from owner and deployer"; exit 1; \
	fi; \
	delay="$${MARKETPLACE_TIMELOCK_MIN_DELAY:-172800}"; \
	if ! printf '%s' "$$delay" | grep -Eq '^[0-9]+$$' || [ "$$delay" -lt 172800 ]; then \
		echo "MARKETPLACE_TIMELOCK_MIN_DELAY must be at least 172800 seconds"; exit 1; \
	fi; \
	echo "StemMarketplaceV2 preflight passed for deployer $$deployer on chain $$actual_chain_id"

deploy-stem-marketplace: preflight-stem-marketplace
	@cd contracts && forge script script/DeployStemMarketplace.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow
	@CHAIN_ID="$${EXPECTED_CHAIN_ID}" RPC_URL="$${RPC_URL}" ./contracts/scripts/write-stem-marketplace-handoff.sh

pause-stem-marketplace:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ]; then echo "PRIVATE_KEY and RPC_URL are required"; exit 1; fi
	@cd contracts && forge script script/SetStemMarketplacePaused.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

schedule-stem-marketplace-upgrade:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ]; then echo "PRIVATE_KEY and RPC_URL are required"; exit 1; fi
	@cd contracts && UPGRADE_ACTION=schedule forge script script/UpgradeStemMarketplace.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

execute-stem-marketplace-upgrade:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ] || [ -z "$${NEW_IMPLEMENTATION:-}" ]; then echo "PRIVATE_KEY, RPC_URL, and NEW_IMPLEMENTATION are required"; exit 1; fi
	@cd contracts && UPGRADE_ACTION=execute forge script script/UpgradeStemMarketplace.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

smoke-stem-marketplace:
	@if [ -z "$${RPC_URL:-}" ]; then echo "RPC_URL is required"; exit 1; fi
	@cd contracts && forge script script/SmokeStemMarketplace.s.sol --rpc-url "$${RPC_URL}"

verify-stem-marketplace-sourcify:
	@BROADCAST_FILE="$${BROADCAST_FILE:-contracts/broadcast/DeployStemMarketplace.s.sol/84532/run-latest.json}" ./contracts/scripts/verify-base-sepolia-sourcify.sh

set-marketplace-protocol-fee:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be the StemMarketplaceV2 owner"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using owner signer from PRIVATE_KEY for StemMarketplaceV2 config update"; \
	(cd contracts && forge script script/SetMarketplaceProtocolFee.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ StemMarketplaceV2 protocol fee operation complete"

set-show-campaign-fee-config:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be the ShowCampaignEscrow owner"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using owner signer from PRIVATE_KEY for ShowCampaignEscrow fee config update"; \
	(cd contracts && forge script script/SetShowCampaignFeeConfig.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ ShowCampaignEscrow fee config operation complete"

set-show-campaign-confirmer:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be the ShowCampaignEscrow owner"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using owner signer from PRIVATE_KEY for ShowCampaignEscrow confirmer update"; \
	(cd contracts && forge script script/SetShowCampaignConfirmer.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ ShowCampaignEscrow confirmer operation complete"

pause-show-campaign-escrow:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be the ShowCampaignEscrow owner"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using owner signer from PRIVATE_KEY for ShowCampaignEscrow pause update"; \
	(cd contracts && forge script script/SetShowCampaignPaused.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ ShowCampaignEscrow pause operation complete"

create-show-campaign:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be the ShowCampaignEscrow owner"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using owner signer from PRIVATE_KEY to create and activate a Show campaign"; \
	(cd contracts && forge script script/CreateShowCampaign.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ Show campaign create/activate operation complete"

confirm-show-campaign-booking:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be an allowed ShowCampaignEscrow confirmer"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using signer from PRIVATE_KEY to confirm Show campaign booking"; \
	(cd contracts && forge script script/ConfirmShowCampaignBooking.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ Show campaign booking confirmation operation complete"

confirm-show-campaign-fulfillment:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required; signer must be an allowed ShowCampaignEscrow confirmer"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using signer from PRIVATE_KEY to confirm Show campaign fulfillment"; \
	(cd contracts && forge script script/ConfirmShowCampaignFulfillment.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ Show campaign fulfillment confirmation operation complete"

release-show-campaign-funds:
	@if [ -z "$${PRIVATE_KEY:-}" ]; then \
		echo "PRIVATE_KEY is required"; \
		exit 1; \
	fi
	@rpc_url="$${RPC_URL:-$(BASE_SEPOLIA_RPC_URL)}"; \
	echo "Using signer from PRIVATE_KEY to release Show campaign funds"; \
	(cd contracts && forge script script/ReleaseShowCampaignFunds.s.sol --rpc-url "$$rpc_url" --broadcast --evm-version cancun --via-ir --slow); \
	echo "✓ Show campaign funds release operation complete"

verify-base-sepolia:
	BASE_SEPOLIA_RPC_URL="$(BASE_SEPOLIA_RPC_URL)" BROADCAST_FILE="$(BROADCAST_FILE)" ./contracts/scripts/verify-base-sepolia.sh

verify-base-sepolia-sourcify:
	BROADCAST_FILE="$(BROADCAST_FILE)" ./contracts/scripts/verify-base-sepolia-sourcify.sh

infra-init:
	$(moved_to_resonate_iac)

infra-plan:
	$(moved_to_resonate_iac)

infra-apply:
	$(moved_to_resonate_iac)

infra-destroy:
	$(moved_to_resonate_iac)



backend-dev-prep: dev-clean
	@# Ensure PubSub emulator env is set for the NestJS process
	@if ! grep -q '^PUBSUB_EMULATOR_HOST' backend/.env 2>/dev/null; then \
		echo 'PUBSUB_EMULATOR_HOST=localhost:8085' >> backend/.env; \
		echo 'GCP_PROJECT_ID=resonate-local' >> backend/.env; \
		echo 'STEM_PROCESSING_MODE=pubsub' >> backend/.env; \
		echo "✅ Added PubSub emulator config to backend/.env"; \
	fi
	@if ! nc -z localhost 5432 >/dev/null 2>&1; then \
		echo "❌ Postgres is not reachable on localhost:5432"; \
		echo "Run 'make dev-up' in this repo to start local Postgres, Redis, and PubSub, then retry make backend-dev."; \
		echo "backend/.env currently points DATABASE_URL at localhost:5432."; \
		exit 1; \
	fi

# Local backend dev server on Bun (default): runs src/ directly and restarts on change.
backend-dev: backend-dev-prep
	@command -v bun >/dev/null 2>&1 || { \
		echo "❌ Bun is not installed. The backend runs on Bun by default (docs/engineering/bun-aot-backend.md)."; \
		echo "Install Bun 1.5+ (https://bun.com/docs/installation), or run 'make backend-dev-node' to use Node."; \
		exit 1; \
	}
	cd backend && npm run prisma:generate && npm run prisma:migrate && npm run start:dev

# Fallback: the same dev server on Node (ts-node-dev) instead of Bun.
backend-dev-node: backend-dev-prep
	cd backend && npm run prisma:generate && npm run prisma:migrate && npm run start:dev:node

web-dev: dev-clean
	cd web && NEXT_PUBLIC_API_URL=http://localhost:3000 npm run dev

grant-admin-dev:
	@if [ -z "$(ADDRESS)" ]; then \
		echo "Usage: make grant-admin-dev ADDRESS=0x..."; \
		exit 1; \
	fi
	./backend/scripts/grant-admin-dev.sh "$(ADDRESS)"

db-reset:
	cd backend && npm exec -- prisma migrate reset --force && npm exec -- prisma db seed

dev-clean:
	@echo "Cleaning up dev ports 3000, 3001..."
	-lsof -i :3000 -t | xargs -r kill -9
	-lsof -i :3001 -t | xargs -r kill -9
	@echo "Done."

# ============================================
# Local Account Abstraction Development
# ============================================

# Isolated Kernel v4 compatibility harness. This never changes the default
# contracts profile or deploys an account to a network.
kernel-v4-build:
	cd contracts/kernel-v4 && forge build

kernel-v4-test:
	cd contracts/kernel-v4 && forge test --match-path test/KernelFactoryCompatibility.t.sol

local-aa-up:
	docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile local-aa up -d
	@echo "Waiting for local Anvil on localhost:8545..."
	@for attempt in $$(seq 1 60); do \
		nc -z localhost 8545 >/dev/null 2>&1 && exit 0; \
		sleep 1; \
	done; echo "Error: Anvil did not become reachable within 60 seconds." >&2; exit 1
	@echo "Waiting for local Alto bundler on localhost:4337..."
	@for attempt in $$(seq 1 60); do \
		nc -z localhost 4337 >/dev/null 2>&1 && exit 0; \
		sleep 1; \
	done; echo "Error: Alto did not open port 4337 within 60 seconds." >&2; exit 1
	@echo "✅ Local AA ports are reachable; deploy the EntryPoint next"

local-aa-down:
	docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile local-aa --profile fork-aa --profile custom-aa down

# Deploy AA contracts to local Anvil
local-aa-deploy:
	cd contracts && ALLOW_DEFAULT_ANVIL_PRIVATE_KEY=$${ALLOW_DEFAULT_ANVIL_PRIVATE_KEY:-true} forge script script/DeployLocalAA.s.sol --rpc-url http://localhost:8545 --broadcast
	@echo "Waiting for Alto to advertise the deployed EntryPoint..."
	@for attempt in $$(seq 1 60); do \
		curl -fsS -H 'content-type: application/json' \
			--data '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' \
			http://localhost:4337 2>/dev/null | jq -e '.result | length > 0' >/dev/null 2>&1 && exit 0; \
		sleep 1; \
	done; echo "Error: Alto did not advertise an EntryPoint within 60 seconds." >&2; exit 1
	@echo ""
	@echo "Updating configuration files..."
	./contracts/scripts/update-aa-config.sh

# Deploy the AA stack to an externally managed local devnet. The caller must
# explicitly authorize the signer through PRIVATE_KEY or the isolated-devnet
# ALLOW_DEFAULT_ANVIL_PRIVATE_KEY escape hatch from DeploymentKey.s.sol.
local-aa-deploy-custom:
	@: "$${AA_CHAIN_ID:?AA_CHAIN_ID is required}"
	@: "$${AA_RPC_URL:?AA_RPC_URL is required}"
	cd contracts && forge script script/DeployLocalAA.s.sol --rpc-url "$${AA_RPC_URL}" --broadcast $${AA_FORGE_FLAGS:-}

# Start repository-owned Alto against a custom execution RPC. AA_ALTO_RPC_URL
# must be reachable from Docker (for a host-published Kurtosis port, use
# http://host.docker.internal:<port> on Linux/macOS).
local-aa-custom-up:
	@: "$${AA_CHAIN_ID:?AA_CHAIN_ID is required}"
	@: "$${AA_ALTO_RPC_URL:?AA_ALTO_RPC_URL is required}"
	@: "$${AA_EXECUTOR_PRIVATE_KEY:?AA_EXECUTOR_PRIVATE_KEY is required}"
	@: "$${AA_UTILITY_PRIVATE_KEY:?AA_UTILITY_PRIVATE_KEY is required}"
	@entry_point="$${AA_ENTRY_POINT:-$$(jq -r '.transactions[] | select(.transactionType == "CREATE" and .contractName == "EntryPoint") | .contractAddress' contracts/broadcast/DeployLocalAA.s.sol/$${AA_CHAIN_ID}/run-latest.json | tail -1)}"; \
	if ! printf '%s' "$$entry_point" | grep -Eq '^0x[0-9a-fA-F]{40}$$'; then \
		echo "Error: deploy EntryPoint first or set AA_ENTRY_POINT." >&2; \
		exit 1; \
	fi; \
	AA_ENTRY_POINT="$$entry_point" AA_BUNDLER_PORT="$(AA_BUNDLER_PORT)" \
		docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile custom-aa up -d alto-bundler-custom
	@echo "Waiting for custom Alto to advertise the deployed EntryPoint..."
	@entry_point="$${AA_ENTRY_POINT:-$$(jq -r '.transactions[] | select(.transactionType == "CREATE" and .contractName == "EntryPoint") | .contractAddress' contracts/broadcast/DeployLocalAA.s.sol/$${AA_CHAIN_ID}/run-latest.json | tail -1)}"; \
	for attempt in $$(seq 1 90); do \
		curl -fsS -H 'content-type: application/json' \
			--data '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' \
			http://localhost:$(AA_BUNDLER_PORT) 2>/dev/null | \
			jq -e --arg entry_point "$$entry_point" '.result | map(ascii_downcase) | index($$entry_point | ascii_downcase) != null' >/dev/null 2>&1 && exit 0; \
		sleep 1; \
	done; echo "Error: custom Alto did not advertise the deployed EntryPoint within 90 seconds." >&2; exit 1
	@echo "✅ Custom-chain Alto bundler is ready"

local-aa-config-custom:
	@: "$${AA_CHAIN_ID:?AA_CHAIN_ID is required}"
	@: "$${AA_RPC_URL:?AA_RPC_URL is required}"
	./contracts/scripts/update-aa-config.sh --mode custom \
		--chain-id "$${AA_CHAIN_ID}" \
		--rpc-url "$${AA_RPC_URL}" \
		--bundler-url "$${AA_BUNDLER_URL:-http://localhost:$(AA_BUNDLER_PORT)}"

local-aa-custom: local-aa-deploy-custom local-aa-custom-up local-aa-config-custom
	@echo "✅ Custom-chain AA deployment, Alto, and app configuration are ready"

local-aa-config-test:
	./contracts/scripts/test-update-aa-config.sh

# Deploy protocol contracts (StemNFT, Marketplace, TransferValidator, ContentProtection, RevenueEscrow)
# On a Sepolia fork, the on-chain StemNFT predates Phase 2 (missing setContentProtection),
# so we deploy all contracts fresh and update config with the new local addresses.
# On local-only (chain 31337), all contracts are deployed fresh via forge.
deploy-contracts:
	@echo "Deploying Resonate Protocol contracts..."
	cd contracts && ALLOW_DEFAULT_ANVIL_PRIVATE_KEY=$${ALLOW_DEFAULT_ANVIL_PRIVATE_KEY:-true} forge script script/DeployProtocol.s.sol --rpc-url http://localhost:8545 --broadcast
	@echo ""
	@echo "Updating configuration files..."
	./contracts/scripts/update-protocol-config.sh
	@echo "Clearing Next.js cache (env vars are baked at build time)..."
	@rm -rf web/.next
	@echo "✓ Done — restart frontend to use contract addresses"

# Full local contract/config setup in plain local 31337 mode
contracts-deploy-local: local-aa-up
	$(MAKE) local-aa-deploy
	@sleep 1
	$(MAKE) deploy-contracts

deploy-local-payments:
	@echo "Deploying local payment dev contracts..."
	cd contracts && ALLOW_DEFAULT_ANVIL_PRIVATE_KEY=$${ALLOW_DEFAULT_ANVIL_PRIVATE_KEY:-true} forge script script/DeployLocalPayments.s.sol --rpc-url http://localhost:8545 --broadcast
	@echo ""
	@echo "Updating local payment configuration..."
	./contracts/scripts/update-local-payment-config.sh
	@echo "Clearing Next.js cache (payment env vars are baked at build time)..."
	@rm -rf web/.next
	@echo "✓ Local payment contracts and config are ready"

sync-content-protection-stablecoin-stake:
	cd contracts && forge script script/SetContentProtectionStablecoinStake.s.sol --rpc-url $${RPC_URL:-http://localhost:8545} --broadcast
	@echo "✓ Content Protection stablecoin stake amount synced"

pause-content-protection:
	cd contracts && forge script script/SetContentProtectionPaused.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

prepare-content-protection-v6-migration:
	cd contracts && MIGRATION_ACTION=prepare forge script script/MigrateContentProtectionV6.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

execute-content-protection-v6-migration:
	cd contracts && MIGRATION_ACTION=execute forge script script/MigrateContentProtectionV6.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

schedule-content-protection-upgrade:
	cd contracts && UPGRADE_ACTION=schedule forge script script/UpgradeContentProtection.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

execute-content-protection-upgrade:
	cd contracts && UPGRADE_ACTION=execute forge script script/UpgradeContentProtection.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

smoke-content-protection:
	cd contracts && forge script script/SmokeContentProtection.s.sol --rpc-url "$${RPC_URL}" --evm-version cancun --via-ir

# #1759 self-claim follow-through. Run after the V7 upgrade executes (schedule with
# CONTENT_PROTECTION_UPGRADE_CALLDATA=$$(cast calldata "reinitializeV7()")).
# Backfill the claim deadline of stakes deposited before V7; idempotent, safe to rerun.
backfill-content-protection-stake-escrow:
	@: "$${STAKE_ESCROW_TOKEN_IDS:?STAKE_ESCROW_TOKEN_IDS (comma-separated token ids) is required}"
	cd contracts && forge script script/BackfillContentProtectionStakeEscrow.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

# Authorise DisputeResolution to hold stakes, then turn dispute stake locking on.
configure-content-protection-stake-lock:
	@: "$${DISPUTE_RESOLUTION_ADDRESS:?DISPUTE_RESOLUTION_ADDRESS is required}"
	@: "$${CURATION_REWARDS_ADDRESS:?CURATION_REWARDS_ADDRESS is required}"
	cd contracts && forge script script/ConfigureContentProtectionStakeLock.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow

# Replace the dispute stack next to a V7 ContentProtection (#1759): a lock-capable
# DisputeResolution and its CurationRewards. PREVIOUS_DISPUTE_RESOLUTION_ADDRESS
# continues the dispute ids of the stack being replaced; see the operations runbook.
deploy-dispute-stack:
	@if [ -z "$${PRIVATE_KEY:-}" ] || [ -z "$${RPC_URL:-}" ] || [ -z "$${EXPECTED_CHAIN_ID:-}" ]; then \
		echo "PRIVATE_KEY, RPC_URL, and EXPECTED_CHAIN_ID are required"; exit 1; \
	fi
	@actual_chain_id="$$(cast chain-id --rpc-url "$${RPC_URL}")"; \
	if [ "$$actual_chain_id" != "$${EXPECTED_CHAIN_ID}" ]; then echo "RPC resolved chain $$actual_chain_id; expected $${EXPECTED_CHAIN_ID}"; exit 1; fi; \
	if [ -z "$${CONTENT_PROTECTION_ADDRESS:-$${CONTENT_PROTECTION_PROXY:-}}" ]; then echo "CONTENT_PROTECTION_ADDRESS or CONTENT_PROTECTION_PROXY is required"; exit 1; fi
	@cd contracts && forge script script/DeployDisputeStack.s.sol --rpc-url "$${RPC_URL}" --broadcast --evm-version cancun --via-ir --slow
	@CHAIN_ID="$${EXPECTED_CHAIN_ID}" RPC_URL="$${RPC_URL}" \
		BROADCAST_FILE="contracts/broadcast/DeployDisputeStack.s.sol/$${EXPECTED_CHAIN_ID}/run-latest.json" \
		./contracts/scripts/write-dispute-stack-handoff.sh

payments-dev-up: dev-up local-aa-up
	$(MAKE) local-aa-deploy
	@sleep 1
	$(MAKE) deploy-contracts
	$(MAKE) deploy-local-payments
	$(MAKE) payments-dev-status

payments-dev-reset:
	@if ! nc -z localhost 8545 >/dev/null 2>&1; then \
		echo "❌ Local Anvil is not reachable on localhost:8545"; \
		echo "Run 'make payments-dev-up' first."; \
		exit 1; \
	fi
	$(MAKE) deploy-contracts
	$(MAKE) deploy-local-payments
	@rm -rf web/.next
	@echo "✓ Local payment state reset"

payments-dev-status:
	./contracts/scripts/payments-dev-status.sh

# Update .env files with deployed AA contract addresses
local-aa-config:
	./contracts/scripts/update-aa-config.sh

# Start web frontend in local AA mode
web-dev-local:
	@rm -rf web/.next
	@AA_ENTRY_POINT=$$(grep '^AA_ENTRY_POINT=' backend/.env 2>/dev/null | cut -d= -f2-); \
	AA_FACTORY=$$(grep '^AA_FACTORY=' backend/.env 2>/dev/null | cut -d= -f2-); \
	echo "Starting local web dev with chainId=31337, entryPoint=$$AA_ENTRY_POINT, factory=$$AA_FACTORY"; \
	cd web && \
	NEXT_PUBLIC_API_URL=http://localhost:3000 \
	NEXT_PUBLIC_CHAIN_ID=31337 \
	NEXT_PUBLIC_RPC_URL=http://localhost:8545 \
	NEXT_PUBLIC_AA_ENTRY_POINT=$$AA_ENTRY_POINT \
	NEXT_PUBLIC_AA_FACTORY=$$AA_FACTORY \
	npm run dev

# View local AA logs
local-aa-logs:
	docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile local-aa --profile fork-aa --profile custom-aa logs -f

# ============================================
# Forked Sepolia AA Development (ZeroDev)
# ============================================
# Uses anvil --fork-url to fork Sepolia where ZeroDev contracts
# are already deployed. Uses SEPOLIA_RPC_URL or falls back to dRPC.

anvil-fork:
	docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile fork-aa up -d anvil-fork
	@echo "Waiting for Sepolia fork on localhost:8545..."
	@until nc -z localhost 8545 >/dev/null 2>&1; do sleep 1; done
	@echo "✅ Forked Anvil is ready on localhost:8545"

local-aa-fork:
	docker compose -f $(AA_INFRA_COMPOSE_FILE) --profile fork-aa up -d
	@echo "Waiting for Sepolia fork on localhost:8545..."
	@until nc -z localhost 8545 >/dev/null 2>&1; do sleep 1; done
	@echo "Waiting for forked Alto bundler on localhost:4337..."
	@until nc -z localhost 4337 >/dev/null 2>&1; do sleep 1; done
	./contracts/scripts/update-aa-config.sh --mode fork
	@echo ""
	@echo "✅ Forked Sepolia AA infra is ready: Anvil fork + Alto bundler"

# Start web frontend in forked Sepolia mode
web-dev-fork:
	@rm -rf web/.next
	@AA_ENTRY_POINT=$$(grep '^AA_ENTRY_POINT=' backend/.env 2>/dev/null | cut -d= -f2-); \
	AA_FACTORY=$$(grep '^AA_FACTORY=' backend/.env 2>/dev/null | cut -d= -f2-); \
	echo "Starting forked web dev with chainId=11155111, entryPoint=$$AA_ENTRY_POINT, factory=$$AA_FACTORY"; \
	cd web && \
	NEXT_PUBLIC_API_URL=http://localhost:3000 \
	NEXT_PUBLIC_ZERODEV_PROJECT_ID= \
	NEXT_PUBLIC_CHAIN_ID=11155111 \
	NEXT_PUBLIC_RPC_URL=http://localhost:8545 \
	NEXT_PUBLIC_AA_ENTRY_POINT=$$AA_ENTRY_POINT \
	NEXT_PUBLIC_AA_FACTORY=$$AA_FACTORY \
	npm run dev

# ============================================
# PubSub Emulator Helpers
# ============================================

# Manually create PubSub topics/subscriptions (recovery when emulator state is lost)
pubsub-init:
	@echo "Creating PubSub topics and subscriptions on emulator..."
	@curl -sf -X PUT http://localhost:8085/v1/projects/resonate-local/topics/stem-separate > /dev/null 2>&1 || true
	@curl -sf -X PUT http://localhost:8085/v1/projects/resonate-local/topics/stem-results > /dev/null 2>&1 || true
	@curl -sf -X PUT http://localhost:8085/v1/projects/resonate-local/subscriptions/stem-separate-worker \
		-H 'Content-Type: application/json' \
		-d '{"topic":"projects/resonate-local/topics/stem-separate","ackDeadlineSeconds":600}' > /dev/null 2>&1 || true
	@curl -sf -X PUT http://localhost:8085/v1/projects/resonate-local/subscriptions/stem-results-backend \
		-H 'Content-Type: application/json' \
		-d '{"topic":"projects/resonate-local/topics/stem-results","ackDeadlineSeconds":600}' > /dev/null 2>&1 || true
	@echo "✅ PubSub topics: stem-separate, stem-results"
	@echo "✅ PubSub subscriptions: stem-separate-worker, stem-results-backend"

# ============================================
# Demucs AI Stem Separation Worker
# ============================================

# Build local CPU Demucs worker image
worker-build:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	docker build \
		-f workers/demucs/Dockerfile \
		-t $(DEMUCS_IMAGE_NAME) \
		workers/demucs

# Start local CPU Demucs worker container
worker-up:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	@if ! docker image inspect $(DEMUCS_IMAGE_NAME) >/dev/null 2>&1; then \
		echo "Demucs image $(DEMUCS_IMAGE_NAME) not found; building it first..."; \
		$(MAKE) worker-build; \
	fi
	-$(MAKE) worker-down
	docker run --rm -d \
		--name $(DEMUCS_CONTAINER_NAME) \
		-p 8000:8000 \
		--add-host=host.docker.internal:host-gateway \
		-e PROCESSING_MODE=pubsub \
		-e STORAGE_MODE=local \
		-e OUTPUT_DIR=/outputs \
		-e GCP_PROJECT_ID=resonate-local \
		-e PUBSUB_EMULATOR_HOST=host.docker.internal:8085 \
		-e PUBSUB_SUBSCRIPTION=stem-separate-worker \
		-e PUBSUB_RESULTS_TOPIC=stem-results \
		-e TORCHAUDIO_USE_BACKEND_DISPATCHER=1 \
		-v "$(DEMUCS_OUTPUT_DIR):/outputs" \
		$(DEMUCS_IMAGE_NAME)
	@echo "✅ Demucs worker is running as $(DEMUCS_CONTAINER_NAME) on localhost:8000"

# Stop local Demucs worker container
worker-down:
	-docker rm -f $(DEMUCS_CONTAINER_NAME) >/dev/null 2>&1 || true

# View Demucs worker logs
worker-logs:
	docker logs -f $(DEMUCS_CONTAINER_NAME)

# Build local GPU Demucs worker image
worker-gpu-build:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	docker build \
		-f workers/demucs/Dockerfile.gpu \
		-t $(DEMUCS_GPU_IMAGE_NAME) \
		workers/demucs

# Start Demucs worker with GPU acceleration (requires NVIDIA GPU + Container Toolkit)
worker-gpu:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	@if ! docker image inspect $(DEMUCS_GPU_IMAGE_NAME) >/dev/null 2>&1; then \
		echo "Demucs GPU image $(DEMUCS_GPU_IMAGE_NAME) not found; building it first..."; \
		$(MAKE) worker-gpu-build; \
	fi
	-$(MAKE) worker-down
	docker run --rm -d \
		--name $(DEMUCS_CONTAINER_NAME) \
		--gpus all \
		-p 8000:8000 \
		--add-host=host.docker.internal:host-gateway \
		-e PROCESSING_MODE=pubsub \
		-e STORAGE_MODE=local \
		-e OUTPUT_DIR=/outputs \
		-e GCP_PROJECT_ID=resonate-local \
		-e PUBSUB_EMULATOR_HOST=host.docker.internal:8085 \
		-e PUBSUB_SUBSCRIPTION=stem-separate-worker \
		-e PUBSUB_RESULTS_TOPIC=stem-results \
		-e NVIDIA_VISIBLE_DEVICES=all \
		-e NVIDIA_DRIVER_CAPABILITIES=compute,utility \
		-e TORCHAUDIO_USE_BACKEND_DISPATCHER=1 \
		-v "$(DEMUCS_OUTPUT_DIR):/outputs" \
		$(DEMUCS_GPU_IMAGE_NAME)
	@echo "✅ GPU Demucs worker is running as $(DEMUCS_CONTAINER_NAME) on localhost:8000"

# Rebuild local CPU Demucs worker image without cache
worker-rebuild:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	docker build --no-cache \
		-f workers/demucs/Dockerfile \
		-t $(DEMUCS_IMAGE_NAME) \
		workers/demucs

# Check Demucs worker health
worker-health:
	@curl -s http://localhost:8000/health | python3 -m json.tool || echo "Worker not responding"

# Skip model pre-caching for faster builds (model downloads on first use)
worker-quick-build:
	@mkdir -p "$(DEMUCS_OUTPUT_DIR)"
	docker build \
		--build-arg CACHE_MODEL=0 \
		-f workers/demucs/Dockerfile \
		-t $(DEMUCS_IMAGE_NAME) \
		workers/demucs
