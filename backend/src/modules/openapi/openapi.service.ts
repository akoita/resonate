import { buildAgentRules } from '../mcp/agent_rules';
import { Injectable, Optional } from '@nestjs/common';
import {
  buildMcpAgentUx,
  buildMcpPaymentCapabilities,
} from '../mcp/mcp.capabilities';
import {
  MCP_CAPABILITY_SCHEMA_VERSION,
  MCP_ENDPOINT_PATHS,
  MCP_ERROR_DETAILS,
  MCP_LICENSE_TIERS,
  MCP_PRO_ERROR_DETAILS,
  MCP_PRO_TOOL_DETAILS,
  MCP_PRO_TOOL_NAMES,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOL_DETAILS,
  MCP_TOOL_NAMES,
} from '../mcp/mcp.constants';
import { PaymentsService } from '../payments/payments.service';
import { X402Config } from '../x402/x402.config';
import { resolveX402AssetInfo, X402_RETRY_HEADERS } from '../x402/x402.public';

type OpenApiDocument = Record<string, unknown>;
type OpenApiSchema = Record<string, unknown>;
type WellKnownDocument = Record<string, unknown>;

@Injectable()
export class OpenApiService {
  constructor(
    private readonly x402Config: X402Config,
    @Optional()
    private readonly paymentsService?: PaymentsService,
  ) {}

  buildDocument(baseUrl: string): OpenApiDocument {
    const freePaymentInfo = this.buildFreePaymentInfo();
    const x402Asset = this.resolveX402Asset();

    return {
      openapi: '3.1.0',
      info: {
        title: 'Resonate API',
        version: '0.1.0',
        description:
          'Machine-readable contract for the public Resonate discovery, storefront, pricing, and x402 payment surfaces.',
        'x-guidance': [
          '# Resonate API',
          '',
          'Recommended flow:',
          '1. Call GET /api/storefront/stems to discover purchasable stems.',
          '2. Call GET /api/storefront/stems/{stemId} or GET /api/stems/{stemId}/x402/info to inspect pricing and licensing.',
          `3. Call GET /api/stems/{stemId}/x402 and handle the 402 challenge via ${X402_RETRY_HEADERS.join(' or ')}.`,
          '4. Retry the paid GET request and read the response receipt headers.',
          '',
          'Agent commerce surface:',
          'External clients should use storefront discovery, x402 payment endpoints, and MCP tools. Resonate does not expose a generic public payment-router endpoint yet; PaymentRouterService is a trusted backend boundary for app and worker flows.',
        ].join('\n'),
      },
      servers: [{ url: baseUrl }],
      paths: {
        '/catalog/published': {
          get: {
            summary: 'List published releases',
            description:
              'Public catalog discovery endpoint returning published releases.',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'limit',
                in: 'query',
                schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
              },
              {
                name: 'primaryArtist',
                in: 'query',
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Published releases returned successfully.',
                content: {
                  'application/json': {
                    schema: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/ReleaseSummary' },
                    },
                  },
                },
              },
            },
          },
        },
        '/catalog/releases/{releaseId}': {
          get: {
            summary: 'Get release detail',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'releaseId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Release detail returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ReleaseDetail' },
                  },
                },
              },
              '404': {
                description: 'Release not found.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
            },
          },
        },
        '/catalog/releases/{releaseId}/artwork/v{artworkRevision}': {
          get: {
            summary: 'Get versioned release artwork',
            description:
              'Returns the current public artwork for a server-issued revision. Current and earlier positive revisions remain readable; future or malformed revisions return 404.',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'releaseId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
              {
                name: 'artworkRevision',
                in: 'path',
                required: true,
                schema: { type: 'integer', minimum: 1 },
              },
            ],
            responses: {
              '200': {
                description: 'Release artwork returned successfully.',
                content: {
                  'image/*': {
                    schema: { type: 'string', format: 'binary' },
                  },
                },
              },
              '404': {
                description: 'Artwork or revision not found.',
              },
            },
          },
        },
        '/catalog/tracks/{trackId}': {
          get: {
            summary: 'Get track detail',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'trackId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Track detail returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/TrackDetail' },
                  },
                },
              },
              '404': {
                description: 'Track not found.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
            },
          },
        },
        '/api/storefront/stems': {
          get: {
            summary: 'Search public storefront stems',
            description:
              'Primary machine-first discovery endpoint for purchasable public stems.',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'q',
                in: 'query',
                schema: { type: 'string' },
              },
              {
                name: 'stemType',
                in: 'query',
                schema: { type: 'string' },
              },
              {
                name: 'hasIpnft',
                in: 'query',
                schema: { type: 'boolean' },
              },
              {
                name: 'limit',
                in: 'query',
                schema: { type: 'integer', minimum: 1, maximum: 100, default: 24 },
              },
            ],
            responses: {
              '200': {
                description: 'Storefront search results returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/StorefrontStemSearchResponse' },
                  },
                },
              },
            },
          },
        },
        '/api/storefront/stems/{stemId}': {
          get: {
            summary: 'Get public storefront stem detail',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'stemId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Storefront stem detail returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/StorefrontStemDetail' },
                  },
                },
              },
              '404': {
                description: 'Public storefront stem not found.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
            },
          },
        },
        '/api/stem-pricing/templates': {
          get: {
            summary: 'List pricing templates',
            'x-payment-info': freePaymentInfo,
            responses: {
              '200': {
                description: 'Pricing templates returned successfully.',
                content: {
                  'application/json': {
                    schema: {
                      type: 'array',
                      items: { type: 'object', additionalProperties: true },
                    },
                  },
                },
              },
            },
          },
        },
        '/api/stem-pricing/split': {
          get: {
            summary: 'Split of a source stem sale per licence tier',
            'x-payment-info': freePaymentInfo,
            responses: {
              '200': {
                description:
                  'Platform fee and artist share in basis points for personal, remix and commercial sales.',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['minArtistBps', 'tiers'],
                      properties: {
                        minArtistBps: { type: 'integer' },
                        tiers: {
                          type: 'object',
                          additionalProperties: {
                            type: 'object',
                            required: ['platformFeeBps', 'artistBps'],
                            properties: {
                              platformFeeBps: { type: 'integer' },
                              artistBps: { type: 'integer' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        '/api/stem-pricing/batch-get': {
          get: {
            summary: 'Fetch pricing for multiple stems',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'stemIds',
                in: 'query',
                required: true,
                schema: { type: 'string' },
                description: 'Comma-separated stem ids.',
              },
            ],
            responses: {
              '200': {
                description: 'Stem pricing returned successfully.',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      additionalProperties: {
                        $ref: '#/components/schemas/StemPricing',
                      },
                    },
                  },
                },
              },
            },
          },
        },
        '/api/stem-pricing/{stemId}': {
          get: {
            summary: 'Fetch pricing for a single stem',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'stemId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Stem pricing returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/StemPricing' },
                  },
                },
              },
            },
          },
        },
        '/api/stems/{stemId}/x402/info': {
          get: {
            summary: 'Inspect x402 purchase metadata for a stem',
            description:
              'Free endpoint used to discover pricing, license options, and payment instructions before paying.',
            'x-payment-info': freePaymentInfo,
            parameters: [
              {
                name: 'stemId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Stem x402 metadata returned successfully.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/X402StemInfo' },
                  },
                },
              },
              '404': {
                description: 'Stem not found or x402 disabled.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
            },
          },
        },
        '/api/stems/{stemId}/x402': {
          get: {
            summary: 'Purchase and download a stem via x402',
            description:
              'Paid endpoint. Call the free info endpoint first, handle the x402 challenge, then retry with PAYMENT-SIGNATURE. Legacy X-PAYMENT retries remain supported for compatibility.',
            'x-payment-info': {
              authMode: 'paid',
              protocol: 'x402',
              protocols: ['x402'],
              currency: x402Asset.symbol,
              asset: {
                assetId: x402Asset.assetId,
                address: x402Asset.address,
                symbol: x402Asset.symbol,
                name: x402Asset.name,
                decimals: x402Asset.decimals,
              },
              price: {
                mode: 'dynamic',
                currency: x402Asset.symbol,
                min: '0',
                max: '500',
              },
              minPrice: {
                currency: x402Asset.symbol,
                amount: '0',
              },
              maxPrice: {
                currency: x402Asset.symbol,
                amount: '500',
              },
              quote: {
                endpoint: '/api/stems/{stemId}/x402/info',
                schema: '#/components/schemas/X402StemInfo',
              },
              challenge: {
                status: 402,
                schema: '#/components/schemas/X402PaymentRequired',
              },
              x402: {
                quoteEndpoint: '/api/stems/{stemId}/x402/info',
                network: this.x402Config.network,
                retryHeaders: [...X402_RETRY_HEADERS],
              },
            },
            parameters: [
              {
                name: 'stemId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '200': {
                description: 'Stem audio returned after successful x402 payment.',
                headers: {
                  'X-Resonate-License': {
                    schema: { type: 'string' },
                    description: 'Resolved license key attached to the paid download.',
                  },
                  'X-Resonate-Receipt': {
                    schema: { type: 'string' },
                    description:
                      'Base64url-encoded machine-readable purchase receipt.',
                  },
                  'X-Resonate-Receipt-Id': {
                    schema: { type: 'string' },
                    description: 'Stable purchase receipt identifier.',
                  },
                  'X-Resonate-Receipt-Content-Type': {
                    schema: { type: 'string' },
                    description:
                      'Receipt media type for the X-Resonate-Receipt payload.',
                  },
                },
                content: {
                  'application/octet-stream': {
                    schema: {
                      type: 'string',
                      format: 'binary',
                    },
                  },
                },
              },
              '402': {
                description: 'Payment required. Retry after satisfying the x402 challenge.',
                headers: {
                  'PAYMENT-REQUIRED': {
                    schema: { type: 'string' },
                    description:
                      'Base64-encoded x402 v2 payment challenge mirrored from the JSON response body.',
                  },
                },
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/X402PaymentRequired' },
                  },
                },
              },
              '404': {
                description: 'Stem not found, unavailable, or x402 disabled.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
              '500': {
                description: 'Download failed.',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ErrorResponse' },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          ErrorResponse: {
            type: 'object',
            properties: {
              error: { type: 'string' },
              message: { type: 'string' },
            },
            required: ['error'],
          },
          ReleaseSummary: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              primaryArtist: { type: 'string', nullable: true },
              genre: { type: 'string', nullable: true },
              artworkUrl: { type: 'string', nullable: true },
              artworkRevision: { type: 'integer', minimum: 1 },
            },
            required: ['id', 'title'],
          },
          ReleaseDetail: {
            allOf: [
              { $ref: '#/components/schemas/ReleaseSummary' },
              {
                type: 'object',
                properties: {
                  tracks: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/TrackDetail' },
                  },
                },
              },
            ],
          },
          TrackDetail: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              artist: { type: 'string', nullable: true },
              stems: {
                type: 'array',
                items: { $ref: '#/components/schemas/StemSummary' },
              },
              audioFeatures: {
                type: 'object',
                nullable: true,
                description:
                  'Full-mix measured tempo, key and energy (#1960). Null when nothing was measured; unmeasured fields are null.',
                properties: {
                  tempoBpm: { type: 'number', nullable: true },
                  tempoConfidence: { type: 'number', nullable: true },
                  key: {
                    type: 'object',
                    nullable: true,
                    properties: {
                      tonic: { type: 'string' },
                      mode: { type: 'string', enum: ['major', 'minor'] },
                      confidence: { type: 'number' },
                    },
                  },
                  camelot: { type: 'string', nullable: true },
                  energy: { type: 'number', nullable: true },
                  source: { type: 'string', enum: ['measured_full_mix'] },
                },
              },
            },
            required: ['id', 'title'],
          },
          StemSummary: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string' },
              title: { type: 'string', nullable: true },
            },
            required: ['id', 'type'],
          },
          StemPricing: {
            type: 'object',
            properties: {
              stemId: { type: 'string' },
              basePlayPriceUsd: { type: 'number', nullable: true },
              remixLicenseUsd: { type: 'number', nullable: true },
              commercialLicenseUsd: { type: 'number', nullable: true },
              floorUsd: { type: 'number', nullable: true },
              ceilingUsd: { type: 'number', nullable: true },
              listingDurationDays: { type: 'integer', nullable: true },
              computed: {
                type: 'object',
                properties: {
                  personal: { type: 'number' },
                  remix: { type: 'number' },
                  commercial: { type: 'number' },
                },
                additionalProperties: false,
                nullable: true,
              },
            },
            required: ['stemId'],
            additionalProperties: true,
          },
          StorefrontStemSearchResponse: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: { $ref: '#/components/schemas/StorefrontStemItem' },
              },
              meta: {
                type: 'object',
                properties: {
                  count: { type: 'integer' },
                  limit: { type: 'integer' },
                },
                required: ['count', 'limit'],
              },
            },
            required: ['items', 'meta'],
          },
          StorefrontStemItem: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              artist: { type: 'string', nullable: true },
              releaseId: { type: 'string' },
              releaseTitle: { type: 'string' },
              trackId: { type: 'string' },
              trackTitle: { type: 'string' },
              stemType: { type: 'string' },
              stemTypes: {
                type: 'array',
                items: { type: 'string' },
              },
              hasIpnft: { type: 'boolean' },
              price: { $ref: '#/components/schemas/PaymentPrice' },
              licenseOptions: {
                type: 'array',
                items: { $ref: '#/components/schemas/LicenseOption' },
              },
              priceSummary: { $ref: '#/components/schemas/PriceSummary' },
              alternativeOffers: {
                type: 'array',
                items: { $ref: '#/components/schemas/AlternativeOffer' },
              },
              previewUrl: { type: 'string' },
              quoteUrl: { type: 'string' },
              purchaseUrl: { type: 'string' },
            },
            required: [
              'id',
              'title',
              'releaseId',
              'releaseTitle',
              'trackId',
              'trackTitle',
              'stemType',
              'stemTypes',
              'hasIpnft',
              'price',
              'licenseOptions',
              'priceSummary',
              'alternativeOffers',
              'previewUrl',
              'quoteUrl',
              'purchaseUrl',
            ],
          },
          StorefrontStemDetail: {
            allOf: [
              { $ref: '#/components/schemas/StorefrontStemItem' },
              {
                type: 'object',
                properties: {
                  preview: {
                    type: 'object',
                    properties: {
                      url: { type: 'string' },
                      mimeType: { type: 'string' },
                    },
                    required: ['url', 'mimeType'],
                  },
                  pricing: {
                    type: 'object',
                    properties: {
                      currency: { type: 'string' },
                      licenses: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/LicenseOption' },
                      },
                      summary: { $ref: '#/components/schemas/PriceSummary' },
                    },
                    required: ['currency', 'licenses', 'summary'],
                  },
                  rights: {
                    type: 'object',
                    properties: {
                      availableLicenses: {
                        type: 'array',
                        items: { type: 'string' },
                      },
                      assetAccess: { type: 'string' },
                      discoveryAccess: { type: 'string' },
                    },
                    required: ['availableLicenses', 'assetAccess', 'discoveryAccess'],
                  },
                  payment: {
                    type: 'object',
                    properties: {
                      protocol: { type: 'string' },
                      network: { type: 'string' },
                      quoteUrl: { type: 'string' },
                      purchaseUrl: { type: 'string' },
                    },
                    required: ['protocol', 'network', 'quoteUrl', 'purchaseUrl'],
                  },
                  asset: {
                    type: 'object',
                    properties: {
                      kind: { type: 'string' },
                      delivery: { type: 'string' },
                      mimeType: { type: 'string' },
                      durationSeconds: { type: 'number', nullable: true },
                    },
                    required: ['kind', 'delivery', 'mimeType', 'durationSeconds'],
                  },
                },
                required: ['preview', 'pricing', 'rights', 'payment', 'asset'],
              },
            ],
          },
          PaymentPrice: this.buildPaymentPriceSchema(),
          PriceSummary: {
            type: 'object',
            properties: {
              currency: { type: 'string' },
              from: { type: 'string' },
              to: { type: 'string' },
              display: { type: 'string' },
            },
            required: ['currency', 'from', 'to', 'display'],
          },
          LicenseOption: {
            type: 'object',
            properties: {
              key: { type: 'string', enum: ['personal', 'remix', 'commercial'] },
              price: {
                type: 'object',
                properties: {
                  currency: { type: 'string' },
                  amount: { type: 'string' },
                },
                required: ['currency', 'amount'],
              },
              displayPrice: { type: 'string' },
            },
            required: ['key', 'price', 'displayPrice'],
          },
          AlternativeOffer: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              currency: { type: 'string' },
              amountWei: { type: 'string' },
            },
            required: ['type', 'currency', 'amountWei'],
          },
          X402StemInfo: {
            allOf: [
              { $ref: '#/components/schemas/StorefrontStemDetail' },
              {
                type: 'object',
                properties: {
                  stemId: { type: 'string' },
                  type: { type: 'string' },
                  hasNft: { type: 'boolean' },
                  tokenId: { type: 'string', nullable: true },
                  purchase: {
                    type: 'object',
                    properties: {
                      protocol: { type: 'string' },
                      scheme: { type: 'string' },
                      network: { type: 'string' },
                      payTo: { type: 'string' },
                      endpoint: { type: 'string' },
                      quoteUrl: { type: 'string' },
                    },
                    required: ['protocol', 'scheme', 'network', 'payTo', 'endpoint', 'quoteUrl'],
                  },
                  x402: {
                    type: 'object',
                    properties: {
                      network: { type: 'string' },
                      payTo: { type: 'string' },
                      scheme: { type: 'string' },
                      endpoint: { type: 'string' },
                      quoteUrl: { type: 'string' },
                    },
                    required: ['network', 'payTo', 'scheme', 'endpoint', 'quoteUrl'],
                  },
                },
                required: ['stemId', 'type', 'hasNft', 'purchase', 'x402'],
              },
            ],
          },
          X402PaymentRequired: {
            type: 'object',
            properties: {
              x402Version: { type: 'integer', enum: [2] },
              error: { type: 'string' },
              resource: {
                type: 'object',
                properties: {
                  url: { type: 'string' },
                  description: { type: 'string' },
                  mimeType: { type: 'string' },
                },
                required: ['url', 'description', 'mimeType'],
              },
              accepts: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    scheme: { type: 'string' },
                    network: { type: 'string' },
                    amount: { type: 'string' },
                    asset: { type: 'string' },
                    payTo: { type: 'string' },
                    maxTimeoutSeconds: { type: 'integer' },
                    extra: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        version: { type: 'string' },
                        displayPrice: { type: 'string' },
                      },
                      required: ['name', 'version', 'displayPrice'],
                    },
                  },
                  required: [
                    'scheme',
                    'network',
                    'amount',
                    'asset',
                    'payTo',
                    'maxTimeoutSeconds',
                    'extra',
                  ],
                },
              },
            },
            required: ['x402Version', 'error', 'resource', 'accepts'],
          },
        },
      },
    };
  }

  buildWellKnownDocument(baseUrl: string): WellKnownDocument {
    return {
      version: 1,
      provider: 'Resonate',
      protocol: 'x402',
      openapi: `${baseUrl}/openapi.json`,
      network: this.x402Config.network,
      resources: [`GET ${baseUrl}/api/stems/{stemId}/x402`],
      instructions: [
        'Discover public stems with GET /api/storefront/stems.',
        'Inspect pricing with GET /api/stems/{stemId}/x402/info.',
        `Handle the 402 challenge on GET /api/stems/{stemId}/x402 and retry with ${X402_RETRY_HEADERS.join(' or ')}.`,
        'For agent commerce, this x402 surface is the public payment path; the generic payment router is an internal backend boundary.',
      ].join(' '),
    };
  }

  buildMcpWellKnownDocument(baseUrl: string): WellKnownDocument {
    const endpoint = `${baseUrl}/mcp`;

    return {
      schemaVersion: 1,
      capabilitySchemaVersion: MCP_CAPABILITY_SCHEMA_VERSION,
      protocol: 'mcp',
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: MCP_SERVER_INFO,
      transport: {
        type: 'streamable-http',
        endpoint,
      },
      endpoints: {
        mcp: endpoint,
        capabilities: `${baseUrl}/mcp`,
        producerMcp: `${baseUrl}${MCP_ENDPOINT_PATHS.pro}`,
        openapi: `${baseUrl}/openapi.json`,
      },
      tools: [...MCP_TOOL_NAMES],
      toolDetails: [...MCP_TOOL_DETAILS],
      licenseTiers: [...MCP_LICENSE_TIERS],
      capabilities: {
        tools: true,
        // The Resonate card for MCP Apps hosts (#2809).
        resources: true,
        prompts: false,
      },
      // The rules Resonate's agent tools follow (#2811, ADR-TE-9).
      agentRules: buildAgentRules(),
      // The listener endpoint never takes payment (#2821, ADR-TE-9).
      payment: { enabled: false, producerEndpoint: `${baseUrl}${MCP_ENDPOINT_PATHS.pro}` },
      authentication: {
        type: 'none',
        note: 'Public MCP tools do not require a Resonate user JWT. Listener tools need the listener to connect the assistant with OAuth 2.1 (see /.well-known/oauth-protected-resource/mcp). This endpoint has no paid tools.',
      },
      errors: [...MCP_ERROR_DETAILS],
      agentUx: buildMcpAgentUx('listener'),
      // Producers license stems on a separate endpoint (#2821, ADR-TE-3).
      producer: {
        endpoint: `${baseUrl}${MCP_ENDPOINT_PATHS.pro}`,
        tools: [...MCP_PRO_TOOL_NAMES],
        toolDetails: [...MCP_PRO_TOOL_DETAILS],
        payment: buildMcpPaymentCapabilities(
          this.x402Config,
          this.paymentsService?.getPaymentAssets(this.x402Config.chainId).assets,
        ),
        authentication: {
          type: 'x402',
          note: 'Paid stem downloads require an x402 payment proof at the tool layer. No user JWT or OAuth.',
        },
        errors: [...MCP_PRO_ERROR_DETAILS],
        agentUx: buildMcpAgentUx('pro'),
      },
      discovery: {
        convention: '/.well-known/mcp.json',
        authoritativeSource:
          'The MCP initialize response remains the source of truth for live server capabilities.',
      },
      documentation: {
        mcp:
          'https://github.com/akoita/resonate/blob/main/docs/architecture/mcp_server.md',
        // Setup, permissions, privacy and test cases for assistant directories (#2822).
        assistants:
          'https://github.com/akoita/resonate/blob/main/docs/architecture/mcp_directory_review.md',
        x402:
          'https://github.com/akoita/resonate/blob/main/docs/architecture/x402_payments.md',
        externalAgentUx:
          'https://github.com/akoita/resonate/blob/main/docs/strategy/external_agent_application_ux_implementation_plan.md',
        registry:
          'https://github.com/akoita/resonate/blob/main/docs/architecture/x402_registry_registration.md',
      },
    };
  }

  private buildPaymentPriceSchema(): OpenApiSchema {
    return {
      type: 'object',
      properties: {
        currency: { type: 'string' },
        amount: { type: 'string' },
        display: { type: 'string' },
        usd: { type: 'number' },
      },
      required: ['currency', 'amount', 'display', 'usd'],
    };
  }

  private buildFreePaymentInfo(): OpenApiSchema {
    return {
      authMode: 'free',
    };
  }

  private resolveX402Asset() {
    return resolveX402AssetInfo(
      this.x402Config.network,
      this.paymentsService?.getPaymentAssets(this.x402Config.chainId).assets,
    );
  }
}
