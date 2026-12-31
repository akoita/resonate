<div align="center">

<img src="docs/brand/assets/readme-banner.png" alt="Resonate. Fair music, from stem to stage." width="100%">

<br/>
<br/>

[![TypeScript](https://img.shields.io/badge/TypeScript-7C5CFF?style=for-the-badge&logo=typescript&logoColor=white&labelColor=08080F)](https://www.typescriptlang.org/)
[![NestJS](https://img.shields.io/badge/NestJS-7C5CFF?style=for-the-badge&logo=nestjs&logoColor=white&labelColor=08080F)](https://nestjs.com/)
[![Next.js](https://img.shields.io/badge/Next.js-7C5CFF?style=for-the-badge&logo=nextdotjs&logoColor=white&labelColor=08080F)](https://nextjs.org/)
[![Solidity](https://img.shields.io/badge/Solidity-C4B5FD?style=for-the-badge&logo=solidity&logoColor=08080F&labelColor=08080F)](https://soliditylang.org/)
[![Foundry](https://img.shields.io/badge/Foundry-C4B5FD?style=for-the-badge&logo=ethereum&logoColor=08080F&labelColor=08080F)](https://book.getfoundry.sh/)

<br/>

> **🚧 Work in Progress.** This is an experimental project under active development. Not production-ready.

</div>

---

## 🌟 Overview

Resonate is a music platform for independent artists and the professionals who work with their music: DJs, producers and creators. Artists release music, sell licenses to use it, and fund shows with their fans. Professionals find rights-clear music and license it in one step. Listeners get a full music app whose recommendations are never for sale. AI agents reach the same catalog over MCP and x402, always through a priced quote and a signed receipt.

The human studio, storefront API, x402 payment flow, and MCP interface are peers over the same on-chain catalog. Four audiences, one catalog:

- **Artists**: upload releases, price each license tier (personal / remix / commercial), run escrow-backed Shows campaigns with their fans, and keep at least 85% of every sale.
- **DJs, producers and creators**: license stems and tracks with clear terms, remix in Remix Studio, and export what they licensed.
- **Listeners**: player, library, playlists, discovery with readable reasons, Shows and collectibles. Wallet-native purchases. You own what you buy.
- **Agents**: storefront endpoints, licensing-aware quotes, x402 HTTP payments, machine-readable purchase receipts. No account required.

The direction is set by the [business model review](docs/strategy/business-model-review-2026-07.md) and the [taste engine decisions](docs/strategy/taste-engine-decisions.md).

---

## ⚡ Key Capabilities

- **Resonate Shows**: escrow-backed fan campaigns that turn city-level demand into booking signals · [Shows](docs/features/resonate_shows.md)
- **Licensed stems**: every track split into six stems (vocals, drums, bass, guitar, piano, other) and sold as personal, remix or commercial licenses; official artist stems are proposed in [ADR-TE-7](docs/strategy/taste-engine-decisions.md) · [Upload flow](docs/features/artist_upload_flow_mvp.md)
- **Marketplace**: on-chain license sales with stablecoin settlement · [Contracts](docs/smart-contracts/core_contracts.md)
- **Remix Studio**: licensed remixing, with AI parts billed in credits · [Remix Studio](docs/features/remix_studio.md)
- **Taste engine**: one recommendation framework behind the listener AI DJ, the planned Crate Digger for DJs and Scene Scout for artists, with public rules enforced from Vision Sprint 28: no paid ranking, and no agent spends without an approved quote · [Taste intelligence](docs/features/agent_taste_intelligence.md)
- **x402 commerce**: machine-to-machine license purchases over HTTP with USDC settlement and structured receipts · [x402 payments](docs/architecture/x402_payments.md)
- **MCP tools**: `catalog.search`, `stem.quote`, `stem.download` over Streamable HTTP at `/mcp` · [MCP server](docs/architecture/mcp_server.md)
- **Smart accounts**: ERC-4337 Kernel accounts with session keys for gasless UX · [Account abstraction](docs/account-abstraction/account-abstraction.md)
- **Community curation**: dispute flows and curator-resolved content quality signals · [Curation](docs/features/community_curation_disputes.md)

See the [feature catalog](docs/features/README.md) for the full index of implemented, partial, planned, and retired capabilities.

---

## 🏗️ Architecture

[![Resonate application architecture](docs/architecture/resonate-application-architecture.svg)](https://raw.githubusercontent.com/akoita/resonate/main/docs/architecture/resonate-application-architecture.svg)

Resonate deploys as a full-stack music and agent-commerce system: Cloud Run services, Pub/Sub pipelines, Cloud SQL, Redis, GCS, ERC-4337 smart accounts, and a Terraform-managed GCP edge. Ordinary CI validates source; an explicit exact-SHA Release Deployment publishes immutable images and can hand their digest manifest to [`resonate-iac`](https://github.com/akoita/resonate-iac) for infrastructure reconciliation.

[![Resonate deployment architecture](docs/architecture/resonate-deployment-architecture.svg)](https://raw.githubusercontent.com/akoita/resonate/main/docs/architecture/resonate-deployment-architecture.svg)

→ [Application architecture](docs/architecture/application_architecture.md) · [Deployment architecture](docs/architecture/deployment_architecture.md) · Click a diagram to open it full size.

---

## 🚀 Quick Start

> For the full development setup guide with detailed explanations, see [Getting Started](docs/getting-started.md).

### Prerequisites

| Tool | Install |
| --- | --- |
| **Bun** 1.5+ _(backend runtime, default)_ | [bun.com/docs/installation](https://bun.com/docs/installation) (Windows: inside WSL) |
| **Node.js** 22.12+ _(npm, web app, backend fallback)_ | [nodejs.org](https://nodejs.org/) or `nvm install 22` |
| **Docker** | [docker.com/get-started](https://www.docker.com/get-started/) |
| **Make** | Pre-installed on macOS/Linux; Windows: use WSL |
| **Foundry** _(contracts)_ | [getfoundry.sh](https://getfoundry.sh/) |

### Forked Sepolia (recommended)

```bash
# Install dependencies
npm install -g npm@11.14.1
cd contracts && ./scripts/install-deps.sh
cd ../backend && npm ci
cd ../web && npm ci --legacy-peer-deps
cd ../desktop && npm ci
cd ..

# Start infrastructure + worker + chain fork + contracts
export SEPOLIA_RPC_URL=https://sepolia.drpc.org
make dev-up
make worker-gpu
make local-aa-fork
make deploy-contracts

# Start services (separate terminals)
make backend-dev     # NestJS API on port 3000, on Bun (Node fallback: make backend-dev-node)
make web-dev-fork    # Next.js on port 3001 (chain 11155111, local RPC)
```

### Local-Only (offline fallback)

```bash
make dev-up
make worker-gpu
make contracts-deploy-local

make backend-dev     # port 3000
make web-dev-local   # port 3001 (chain 31337)
```

### Stop & Clean

```bash
make db-reset        # Reset database
make dev-down        # Stop Postgres, Redis, Pub/Sub, Demucs worker
make local-aa-down   # Stop Anvil + Alto
```

---

## 📖 Documentation

| Document | Description |
| --- | --- |
| [User Guide](docs/features/user_manual.md) | In-app manual at `/help` — how to use Resonate (all personas) |
| [Getting Started](docs/getting-started.md) | Full development setup guide |
| [Feature Catalog](docs/features/README.md) | Index of all platform capabilities |
| [Project Specification](docs/rfc/RESONATE_SPECS.md) | Vision, architecture, and roadmap |
| [Deployment Architecture](docs/architecture/deployment_architecture.md) | GCP, smart accounts, blockchain, x402 topology |
| [Environment Variables](docs/deployment/environment.md) | App runtime and provider configuration |
| [Local AA Development](docs/account-abstraction/local-aa-development.md) | Account abstraction setup |
| [Demucs Worker](workers/demucs/README.md) | GPU stem separation setup |
| [x402 Payments](docs/architecture/x402_payments.md) | Machine-to-machine stem purchases |
| [MCP Server](docs/architecture/mcp_server.md) | Agent tool discovery and setup |
| [Core Contracts](docs/smart-contracts/core_contracts.md) | Stem NFT and marketplace contracts |
| [Troubleshooting](docs/troubleshooting.md) | Common issues and fixes |
| [Contributing](CONTRIBUTING.md) | Contribution guidelines |

---

## 🛠️ Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16, React 19, Zustand, Viem, ZeroDev (ERC-4337 passkeys), Electron (desktop shell) |
| Backend | NestJS, Prisma, BullMQ, Socket.IO, GCP Pub/Sub, PostgreSQL |
| Agents | MCP server, OpenAPI storefront, x402 payments, Google ADK (AI DJ runtime) |
| Blockchain | Solidity, Foundry, ERC-4337, ZeroDev, x402 |
| AI | Demucs (htdemucs_6s), Stable Audio 3 (self-hosted, GPU), Vertex AI (Lyria, Gemini) |
| Analytics | Apache Beam (Dataflow), BigQuery, Dataform |
| Infrastructure | Docker, Redis, GCP Pub/Sub, Cloud Run, GitHub Actions, Terraform (managed in [`resonate-iac`](https://github.com/akoita/resonate-iac)) |

---

## 🙏 Credits

Among other tools, the UI/UX and branding were shaped with help from two Google
Labs experiments: [Stitch](https://stitch.google.com/) (UI and UX design) and
[Pomelli](https://labs.google.com/pomelli/) (brand book draft). See the
[brand guide](docs/brand/README.md#8-credits).

---

## 📄 License

Copyright © 2024-2026 Aboubakar Koïta. All rights reserved. The source is public to read, not licensed for reuse. See [LICENSE](LICENSE); third-party components keep their own licences ([NOTICE](NOTICE)).
