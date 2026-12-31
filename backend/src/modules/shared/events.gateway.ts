import {
    WebSocketGateway,
    WebSocketServer,
    type OnGatewayInit,
    type OnGatewayConnection,
    type OnGatewayDisconnect,
    SubscribeMessage,
    MessageBody,
    ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy, Optional } from '@nestjs/common';
import { EventBus } from './event_bus';
import {
    type CatalogReleaseReadyEvent, type CatalogTrackStatusEvent, type StemsUploadedEvent, type StemsProgressEvent,
    type StemsFailedEvent, type GenerationStartedEvent, type GenerationProgressEvent, type GenerationCompletedEvent,
    type GenerationFailedEvent, type RealtimeAudioEvent, type RealtimeDisconnectedEvent, type MarketplaceListingNotifyEvent,
    type SessionStartedEvent, type SessionEndedEvent, type AgentSelectionEvent, type AgentMixPlannedEvent,
    type AgentDecisionMadeEvent, type AgentPicksRecordedEvent, type ContractStemListedEvent, type ContractStemSoldEvent,
    type ContractListingCancelledEvent, type NotificationCreatedEvent, type ReleaseRightsRequestUpdatedEvent,
    type ContractDisputeFiledEvent, type ContractDisputeResolvedEvent, type ContractDisputeAppealedEvent,
    type AccountChangedEvent, type AccountChangeArea, type ResonateEvent,
} from '../../events/event_types';
import {
    LYRIA_REALTIME_RETIRED_MESSAGE,
    LYRIA_REALTIME_RETIRED_REASON,
    LyriaRealtimeService,
    LyriaRealtimeUnavailableError,
} from '../generation/lyria_realtime.service';
import type { RealtimeSessionOwner } from '../generation/lyria_realtime.service';
import { AuthService } from '../auth/auth.service';
import { SessionOwnerResolver } from './session_owner.resolver';
import { Subscription } from 'rxjs';

interface RealtimeStartPayload {
    trackId?: unknown;
    bpm?: number;
    key?: unknown;
    density?: number;
    brightness?: number;
}

interface RealtimeSessionPayload {
    sessionId?: unknown;
}

/**
 * Playlist events that change what their owner sees in their own lists. Adding
 * a catalog track to a playlist also keeps it in the library, so those two
 * touch both areas.
 */
const PLAYLIST_CHANGES: ReadonlyArray<readonly [ResonateEvent['eventName'], readonly AccountChangeArea[]]> = [
    ['playlist.created', ['playlists', 'library']],
    ['playlist.track_added', ['playlists', 'library']],
    ['playlist.track_removed', ['playlists']],
    ['playlist.updated', ['playlists']],
    ['playlist.visibility_changed', ['playlists']],
    ['playlist.deleted', ['playlists']],
    ['playlist.saved_to_library', ['playlists']],
    ['playlist.removed_from_library', ['playlists']],
];

/** Upper bound on cached sessionId → owner entries used to route agent events. */
const MAX_AGENT_SESSION_OWNERS = 5000;

type RealtimeErrorCode =
    | 'AUTH_REQUIRED'
    | 'INVALID_REQUEST'
    | 'SESSION_ACCESS_DENIED'
    | 'REALTIME_UNAVAILABLE'
    | 'OPERATION_FAILED';

@WebSocketGateway({
    cors: {
        origin: '*',
    },
    transports: ['websocket', 'polling'],
})
@Injectable()
export class EventsGateway implements OnModuleInit, OnModuleDestroy, OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
    @WebSocketServer() server!: Server;
    private readonly logger = new Logger(EventsGateway.name);
    /** Maps sessionId → client socket id for targeted audio delivery */
    private readonly sessionClients = new Map<string, string>();
    /** Maps DJ sessionId → owning userId for routing agent events (bounded, oldest evicted first) */
    private readonly agentSessionOwners = new Map<string, string>();
    private readonly subscriptions: Subscription[] = [];

    constructor(
        private readonly eventBus: EventBus,
        private readonly lyriaRealtime: LyriaRealtimeService,
        @Optional() private readonly authService?: AuthService,
        @Optional() private readonly sessionOwners?: SessionOwnerResolver,
    ) {
        this.subscribeToEvents();
    }

    onModuleInit() { }

    private subscribeToEvents() {
        this.subscriptions.push(this.eventBus.subscribe('stems.progress', (event: StemsProgressEvent) => {
            if (this.server) {
                this.server.emit('release.progress', {
                    releaseId: event.releaseId,
                    trackId: event.trackId,
                    progress: event.progress,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('stems.uploaded', (event: StemsUploadedEvent) => {
            const connectedCount = this.server?.sockets?.sockets?.size ?? 0;
            this.logger.log(`Received stems.uploaded for ${event.releaseId}, broadcasting to ${connectedCount} clients...`);
            if (this.server) {
                this.server.emit('release.status', {
                    releaseId: event.releaseId,
                    artistId: event.artistId,
                    title: event.metadata?.title || 'Unknown Release',
                    status: 'processing',
                });
                this.logger.log(`Emitted release.status (processing) for ${event.releaseId}`);
            } else {
                this.logger.warn('Server not initialized, cannot broadcast stems.uploaded');
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('catalog.release_ready', (event: CatalogReleaseReadyEvent) => {
            this.logger.log(`Received catalog.release_ready for ${event.releaseId}, broadcasting...`);
            if (this.server) {
                this.server.emit('release.status', {
                    releaseId: event.releaseId,
                    artistId: event.artistId,
                    title: event.metadata?.title || 'Unknown Release',
                    status: 'ready',
                });
            } else {
                this.logger.warn('Server not initialized, cannot broadcast catalog.release_ready');
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('stems.failed', (event: StemsFailedEvent) => {
            this.logger.log(`Received stems.failed for ${event.releaseId}, broadcasting...`);
            if (this.server) {
                this.server.emit('release.error', {
                    releaseId: event.releaseId,
                    artistId: event.artistId,
                    error: event.error,
                    status: 'failed',
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('catalog.track_status', (event: CatalogTrackStatusEvent) => {
            this.logger.log(`Received catalog.track_status for track ${event.trackId}: ${event.status}`);
            if (this.server) {
                this.server.emit('track.status', {
                    releaseId: event.releaseId,
                    trackId: event.trackId,
                    status: event.status,
                    ...(event.error ? { error: event.error } : {}),
                });
            }
        }));

        // ---- Agent events → 'agent.event', delivered ONLY to the session owner's user room ----
        // The payloads carry the listener's session request, picks, and LLM reasoning, so
        // they are private: they go to the authenticated `user:<userId>` room and are never
        // broadcast to other (or anonymous) clients.

        this.subscriptions.push(this.eventBus.subscribe('session.started', (event: SessionStartedEvent) => {
            this.logger.log(`Agent session started: ${event.sessionId}`);
            this.rememberAgentSessionOwner(event.sessionId, event.userId);
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-started`,
                type: 'session.started',
                sessionId: event.sessionId,
                message: 'Agent session started',
                timestamp: event.occurredAt,
            });
        }));

        this.subscriptions.push(this.eventBus.subscribe('session.ended', (event: SessionEndedEvent) => {
            this.logger.log(`Agent session ended: ${event.sessionId}`);
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-ended`,
                type: 'session.ended',
                sessionId: event.sessionId,
                message: 'Agent session ended',
                timestamp: event.occurredAt,
            }, { endOfSession: true });
        }));

        this.subscriptions.push(this.eventBus.subscribe('agent.selection', (event: AgentSelectionEvent) => {
            const count = event.count ?? 1;
            const total = event.candidates?.length ?? 0;
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-sel-${event.trackId}`,
                type: 'agent.selection',
                sessionId: event.sessionId,
                message: `Found ${total} tracks, selected ${count} for curation`,
                timestamp: event.occurredAt,
                detail: `Selected ${count} from ${total} candidates`,
            });
        }));

        this.subscriptions.push(this.eventBus.subscribe('agent.mix_planned', (event: AgentMixPlannedEvent) => {
            const title = event.trackTitle ?? event.trackId;
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-mix-${event.trackId}`,
                type: 'agent.mix_planned',
                sessionId: event.sessionId,
                message: `Planning mix for "${title}" — ${event.transition}`,
                timestamp: event.occurredAt,
            });
        }));

        this.subscriptions.push(this.eventBus.subscribe('agent.decision_made', (event: AgentDecisionMadeEvent) => {
            // #2317: a session start emits one event per pick for analytics;
            // the live feed shows the batch once, from the first event.
            if (event.pickIndex != null && event.pickIndex > 0) {
                return;
            }
            let msg: string;
            if (event.reason === 'no_tracks') {
                msg = 'No matching tracks found in catalog';
            } else if (event.reason === 'error') {
                msg = 'Curation encountered an error';
            } else if (
                // #2075: the curator, when recorded, decides; the heuristic is for older events.
                event.curatedBy
                    ? event.curatedBy === 'llm'
                    : event.reasoning || event.latencyMs != null
            ) {
                const latency = event.latencyMs != null ? ` (${(event.latencyMs / 1000).toFixed(1)}s)` : '';
                msg = event.trackId
                    ? (event.pickCount ?? 1) > 1
                        ? `AI selected ${event.pickCount} tracks${latency}`
                        : `AI selected track${latency}`
                    : `AI could not find a suitable track${latency}`;
                if (event.reasoning) {
                    msg += `: ${event.reasoning}`;
                }
            } else {
                const count = event.trackCount ?? 0;
                msg = `Curation complete: ${count} track${count !== 1 ? 's' : ''} selected`;
            }
            if (event.runtimeFallback) {
                msg += ' · rule-based picks (AI curator unavailable)';
            }
            // #2037: what the picks did not match of the described session.
            if (event.coverageSummary) {
                msg += ` · ${event.coverageSummary}`;
            }
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-dec-${Date.now()}-${this.nextAgentEventSeq()}`,
                type: 'agent.decision_made',
                sessionId: event.sessionId,
                message: msg,
                timestamp: event.occurredAt,
                ...(event.coverage ? { coverage: event.coverage } : {}),
                ...(event.curatedBy ? { curatedBy: event.curatedBy } : {}),
                ...(event.runtimeFallback ? { runtimeFallback: event.runtimeFallback } : {}),
                // #2749: the panel shows a calm notice with a retry for a failed run.
                ...(event.reason === 'error' ? { failed: true } : {}),
            });
        }));

        // #2749: the picks a decision chose are now in Session History; the panel fetches them.
        this.subscriptions.push(this.eventBus.subscribe('agent.picks_recorded', (event: AgentPicksRecordedEvent) => {
            this.emitAgentEvent(event, {
                id: `${event.sessionId}-rec-${this.nextAgentEventSeq()}`,
                type: 'agent.picks_recorded',
                sessionId: event.sessionId,
                message: `${event.trackCount} track${event.trackCount === 1 ? '' : 's'} added to the session`,
                timestamp: event.occurredAt,
            });
        }));

        // ---- Marketplace events → broadcast for real-time UI updates ----

        this.subscriptions.push(this.eventBus.subscribe('contract.stem_listed', (event: ContractStemListedEvent) => {
            this.logger.log(`Stem listed: listingId=${event.listingId}, broadcasting...`);
            if (this.server) {
                this.server.emit('marketplace.listing_created', {
                    listingId: event.listingId,
                    tokenId: event.tokenId,
                    seller: event.sellerAddress,
                    price: event.pricePerUnit,
                    paymentToken: event.paymentToken,
                    amount: event.amount,
                    licenseType: event.licenseType ?? 'personal',
                });
            }
        }));

        // Notification-only event from notifyListingCreated endpoint.
        // Broadcasts a WebSocket event for instant UI refresh WITHOUT creating a DB listing.
        // The indexer will create the authoritative listing from the on-chain event.
        this.subscriptions.push(this.eventBus.subscribe('marketplace.listing_notify', (event: MarketplaceListingNotifyEvent) => {
            this.logger.log(`Listing notify: tokenId=${event.tokenId}, broadcasting...`);
            if (this.server) {
                this.server.emit('marketplace.listing_created', {
                    listingId: event.listingId || 'pending',
                    tokenId: event.tokenId,
                    seller: event.sellerAddress,
                    price: event.pricePerUnit,
                    amount: event.amount,
                    licenseType: event.licenseType ?? 'personal',
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('contract.stem_sold', (event: ContractStemSoldEvent) => {
            this.logger.log(`Stem sold: listingId=${event.listingId}, broadcasting...`);
            if (this.server) {
                this.server.emit('marketplace.listing_sold', {
                    listingId: event.listingId,
                    buyer: event.buyerAddress,
                    amount: event.amount,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('contract.listing_cancelled', (event: ContractListingCancelledEvent) => {
            this.logger.log(`Listing cancelled: listingId=${event.listingId}, broadcasting...`);
            if (this.server) {
                this.server.emit('marketplace.listing_cancelled', {
                    listingId: event.listingId,
                });
            }
        }));

        // ---- Dispute notification events → targeted to wallet rooms ----

        this.subscriptions.push(this.eventBus.subscribe('contract.dispute_filed', (event: ContractDisputeFiledEvent) => {
            this.logger.log(`Dispute filed: tokenId=${event.tokenId}, broadcasting...`);
            if (this.server) {
                this.server.emit('dispute.status', {
                    type: 'filed',
                    disputeId: event.disputeId,
                    tokenId: event.tokenId,
                    reporterAddress: event.reporterAddress,
                    timestamp: event.occurredAt,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('contract.dispute_resolved', (event: ContractDisputeResolvedEvent) => {
            this.logger.log(`Dispute resolved: disputeId=${event.disputeId}, broadcasting...`);
            if (this.server) {
                this.server.emit('dispute.status', {
                    type: 'resolved',
                    disputeId: event.disputeId,
                    tokenId: event.tokenId,
                    outcome: event.outcome,
                    timestamp: event.occurredAt,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('contract.dispute_appealed', (event: ContractDisputeAppealedEvent) => {
            this.logger.log(`Dispute appealed: disputeId=${event.disputeId}, broadcasting...`);
            if (this.server) {
                this.server.emit('dispute.status', {
                    type: 'appealed',
                    disputeId: event.disputeId,
                    appealerAddress: event.appealerAddress,
                    appealNumber: event.appealNumber,
                    timestamp: event.occurredAt,
                });
            }
        }));

        // Targeted notification delivery to specific wallet rooms
        this.subscriptions.push(this.eventBus.subscribe('notification.created', (event: NotificationCreatedEvent) => {
            if (this.server) {
                this.server.to(`wallet:${event.walletAddress}`).emit('notification.new', {
                    id: event.notificationId,
                    type: event.type,
                    title: event.title,
                    message: event.message,
                    disputeId: event.disputeId,
                    releaseId: event.releaseId,
                    stemListingId: event.stemListingId,
                    crateId: event.crateId,
                    timestamp: event.occurredAt,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('release_rights.request_updated', (event: ReleaseRightsRequestUpdatedEvent) => {
            if (this.server) {
                const recipients = Array.from(new Set((event.walletAddresses || []).map((value) => value.toLowerCase()).filter(Boolean)));
                for (const walletAddress of recipients) {
                    this.server.to(`wallet:${walletAddress}`).emit('release_rights.request_updated', {
                        requestId: event.requestId,
                        releaseId: event.releaseId,
                        status: event.status,
                        timestamp: event.occurredAt,
                    });
                }
            }
        }));

        // ---- A person's own library and playlists → 'account.changed', to their user room only ----
        // Their other open devices read the list again, so nobody has to reload
        // a page to see what they did elsewhere. The message names an area and
        // nothing else: no title, no id.

        this.subscriptions.push(this.eventBus.subscribe('account.changed', (event: AccountChangedEvent) => {
            this.emitAccountChanged(event.userId, event.area);
        }));

        for (const [eventName, areas] of PLAYLIST_CHANGES) {
            this.subscriptions.push(this.eventBus.subscribe(eventName, (event: ResonateEvent) => {
                const userId = (event as { userId?: unknown }).userId;
                for (const area of areas) this.emitAccountChanged(userId, area);
            }));
        }

        // ---- Generation events → broadcast real-time generation status ----

        this.subscriptions.push(this.eventBus.subscribe('generation.started', (event: GenerationStartedEvent) => {
            this.logger.log(`Generation started: jobId=${event.jobId}`);
            if (this.server) {
                this.server.emit('generation.status', {
                    jobId: event.jobId,
                    status: 'generating',
                    prompt: event.prompt,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('generation.progress', (event: GenerationProgressEvent) => {
            if (this.server) {
                this.server.emit('generation.progress', {
                    jobId: event.jobId,
                    phase: event.phase,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('generation.completed', (event: GenerationCompletedEvent) => {
            this.logger.log(`Generation completed: jobId=${event.jobId}, trackId=${event.trackId}`);
            if (this.server) {
                this.server.emit('generation.status', {
                    jobId: event.jobId,
                    status: 'completed',
                    trackId: event.trackId,
                    releaseId: event.releaseId,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('generation.failed', (event: GenerationFailedEvent) => {
            this.logger.log(`Generation failed: jobId=${event.jobId}: ${event.error}`);
            if (this.server) {
                this.server.emit('generation.error', {
                    jobId: event.jobId,
                    error: event.error,
                });
            }
        }));

        // ============ Realtime Events ============

        this.subscriptions.push(this.eventBus.subscribe('realtime.audio', (event: RealtimeAudioEvent) => {
            const clientId = this.sessionClients.get(event.sessionId);
            if (clientId && this.server) {
                this.server.to(clientId).emit('realtime:audio', {
                    sessionId: event.sessionId,
                    chunk: event.chunk,
                    timestamp: event.timestamp,
                });
            }
        }));

        this.subscriptions.push(this.eventBus.subscribe('realtime.disconnected', (event: RealtimeDisconnectedEvent) => {
            const clientId = this.sessionClients.get(event.sessionId);
            if (clientId && this.server) {
                this.server.to(clientId).emit('realtime:disconnected', {
                    sessionId: event.sessionId,
                    reason: event.reason,
                });
            }
            this.sessionClients.delete(event.sessionId);
        }));
    }

    private emitAccountChanged(userId: unknown, area: AccountChangeArea): void {
        if (!this.server || !this.isValidRealtimeString(userId)) return;
        this.server.to(`user:${userId}`).emit('account.changed', { area });
    }

    private rememberAgentSessionOwner(sessionId: string, userId: unknown): void {
        if (!this.isValidRealtimeString(sessionId) || !this.isValidRealtimeString(userId)) {
            return;
        }
        // Re-insert so the entry counts as the newest.
        this.agentSessionOwners.delete(sessionId);
        while (this.agentSessionOwners.size >= MAX_AGENT_SESSION_OWNERS) {
            const oldest = this.agentSessionOwners.keys().next();
            if (oldest.done) break;
            this.agentSessionOwners.delete(oldest.value);
        }
        this.agentSessionOwners.set(sessionId, userId);
    }

    private agentEventSeq = 0;

    /** Keeps agent event ids distinct when two arrive in the same millisecond (#2749). */
    private nextAgentEventSeq(): number {
        this.agentEventSeq = (this.agentEventSeq + 1) % Number.MAX_SAFE_INTEGER;
        return this.agentEventSeq;
    }

    /**
     * Deliver an agent event to the session owner's user room only. When the owner
     * cannot be determined the event is dropped: it never falls back to a broadcast.
     */
    private emitAgentEvent(
        event: { sessionId: string; userId?: string },
        payload: Record<string, unknown>,
        options?: { endOfSession?: boolean },
    ): void {
        if (!this.server) return;
        const endOfSession = options?.endOfSession === true;
        const sessionId = event.sessionId;

        const owner = this.isValidRealtimeString(event.userId)
            ? event.userId
            : this.agentSessionOwners.get(sessionId);
        if (owner) {
            this.server.to(`user:${owner}`).emit('agent.event', payload);
            if (endOfSession) this.agentSessionOwners.delete(sessionId);
            return;
        }

        if (!this.sessionOwners) {
            this.logger.debug(`Dropping agent event for session ${sessionId}: owner unknown`);
            return;
        }

        this.sessionOwners.resolveSessionOwner(sessionId).then((resolved) => {
            if (!this.isValidRealtimeString(resolved)) {
                this.logger.debug(`Dropping agent event for session ${sessionId}: owner not found`);
                return;
            }
            this.server?.to(`user:${resolved}`).emit('agent.event', payload);
            if (!endOfSession) this.rememberAgentSessionOwner(sessionId, resolved);
        }).catch((error: unknown) => {
            this.logger.warn(`Dropping agent event for session ${sessionId}: owner lookup failed (${error instanceof Error ? error.name : 'unknown error'})`);
        }).finally(() => {
            if (endOfSession) this.agentSessionOwners.delete(sessionId);
        });
    }

    onModuleDestroy(): void {
        this.subscriptions.forEach(s => s.unsubscribe());
        this.subscriptions.length = 0;
    }

    afterInit(server: Server) {
        this.logger.log('Initialized');
    }

    handleConnection(client: Socket) {
        this.logger.log(`Client connected: ${client.id}`);

        // Authenticated sockets join their private user room (agent events are
        // delivered there). Anonymous or invalid-token sockets stay connected for
        // public broadcasts but join no user room.
        const userId = this.authenticateSocket(client);
        if (userId) {
            client.join(`user:${userId}`);
            this.logger.log(`Client ${client.id} joined its authenticated user room`);
        }

        // Signed-in clients may join the room of one of their own wallets for
        // targeted notifications. The optional ack reports whether it joined.
        client.on('wallet:join', (walletAddress: unknown, ack?: unknown) => {
            void this.handleWalletJoin(client, walletAddress, typeof ack === 'function' ? ack as (joined: boolean) => void : undefined);
        });

        client.on('wallet:leave', (walletAddress: string) => {
            if (walletAddress && typeof walletAddress === 'string') {
                const room = `wallet:${walletAddress.toLowerCase()}`;
                client.leave(room);
                this.logger.log(`Client ${client.id} left room ${room}`);
            }
        });
    }

    /**
     * Join `wallet:<address>` only when the socket's handshake token verifies
     * and the address belongs to that user (the user id itself, or the
     * wallet record's address / owner address). Otherwise the socket joins
     * nothing and receives `wallet:error`.
     */
    private async handleWalletJoin(
        client: Socket,
        walletAddress: unknown,
        ack?: (joined: boolean) => void,
    ): Promise<void> {
        const refuse = (code: 'AUTH_REQUIRED' | 'INVALID_REQUEST' | 'WALLET_ACCESS_DENIED') => {
            const messages = {
                AUTH_REQUIRED: 'Authentication required',
                INVALID_REQUEST: 'Invalid wallet address',
                WALLET_ACCESS_DENIED: 'Wallet room unavailable',
            } as const;
            client.emit('wallet:error', { code, message: messages[code] });
            ack?.(false);
        };

        const userId = this.authenticateSocket(client);
        if (!userId) {
            refuse('AUTH_REQUIRED');
            return;
        }
        if (typeof walletAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(walletAddress)) {
            refuse('INVALID_REQUEST');
            return;
        }

        let owned = false;
        try {
            owned = (await this.authService?.isAddressForUser(userId, walletAddress)) ?? false;
        } catch {
            owned = false;
        }
        if (!owned) {
            refuse('WALLET_ACCESS_DENIED');
            return;
        }
        // The socket may have disconnected while ownership was resolved.
        if (client.connected === false) {
            ack?.(false);
            return;
        }

        const room = `wallet:${walletAddress.toLowerCase()}`;
        client.join(room);
        this.logger.log(`Client ${client.id} joined its wallet room`);
        ack?.(true);
    }

    handleDisconnect(client: Socket) {
        this.logger.log(`Client disconnected: ${client.id}`);

        // The service owns the authoritative session map and also sees starts
        // that are still awaiting provider connection.
        this.lyriaRealtime.stopSessionsForSocket(client.id);

        // Remove targeted delivery mappings for this socket after service-level
        // cleanup has cancelled any pending or active sessions.
        for (const [sessionId, socketId] of this.sessionClients.entries()) {
            if (socketId === client.id) {
                this.sessionClients.delete(sessionId);
                this.logger.log(`Cleaned up realtime session ${sessionId} for disconnected client ${client.id}`);
            }
        }
    }

    // Marketplace broadcasts are server-originated only (the listing intent
    // route and the indexer publish them); no socket message triggers one.

    // ============ Realtime Message Handlers ============

    private isValidRealtimeString(value: unknown): value is string {
        return typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
    }

    private emitRealtimeError(
        client: Socket,
        code: RealtimeErrorCode,
        options?: { message?: string; reason?: string; retired?: boolean },
    ): void {
        const messages: Record<RealtimeErrorCode, string> = {
            AUTH_REQUIRED: 'Authentication required',
            INVALID_REQUEST: 'Invalid realtime request',
            SESSION_ACCESS_DENIED: 'Realtime session unavailable',
            REALTIME_UNAVAILABLE: LYRIA_REALTIME_RETIRED_MESSAGE,
            OPERATION_FAILED: 'Realtime operation failed',
        };
        client.emit('realtime:error', {
            code,
            message: options?.message ?? messages[code],
            ...(options?.reason ? { reason: options.reason } : {}),
            ...(options?.retired !== undefined ? { retired: options.retired } : {}),
        });
    }

    private emitRealtimeUnavailable(client: Socket, customMessage?: string): void {
        const availability = this.lyriaRealtime.getAvailability?.();
        this.emitRealtimeError(client, 'REALTIME_UNAVAILABLE', {
            message: customMessage ?? availability?.message ?? LYRIA_REALTIME_RETIRED_MESSAGE,
            reason: availability?.reason ?? LYRIA_REALTIME_RETIRED_REASON,
            retired: true,
        });
    }

    /**
     * Verify the access token from the Socket.IO auth payload and return the
     * verified userId, or null. No query-string, header, or message-body
     * identity is accepted.
     */
    private authenticateSocket(client: Socket): string | null {
        const auth = client.handshake?.auth;
        const rawToken =
            typeof auth === 'string'
                ? auth
                : auth && typeof auth === 'object' && 'token' in auth
                    ? (auth as { token?: unknown }).token
                    : null;
        let identity: { userId: string } | null;
        try {
            identity = this.authService?.verifyAccessToken(rawToken) ?? null;
        } catch {
            identity = null;
        }
        if (!identity || !this.isValidRealtimeString(identity.userId)) {
            return null;
        }
        return identity.userId;
    }

    /** Authenticate each realtime operation from the Socket.IO auth payload. */
    private getRealtimeOwner(client: Socket): RealtimeSessionOwner | null {
        const userId = this.authenticateSocket(client);
        return userId ? { userId, socketId: client.id } : null;
    }

    @SubscribeMessage('realtime:start')
    async handleRealtimeStart(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: RealtimeStartPayload,
    ) {
        const owner = this.getRealtimeOwner(client);
        if (!owner) {
            this.emitRealtimeError(client, 'AUTH_REQUIRED');
            return;
        }

        if (!this.isValidRealtimeString(data?.trackId)) {
            this.emitRealtimeError(client, 'INVALID_REQUEST');
            return;
        }

        this.logger.log(`Realtime start request from ${client.id}: trackId=${data.trackId}`);

        if (!this.lyriaRealtime.isAvailable()) {
            this.emitRealtimeUnavailable(client);
            return;
        }

        try {
            const sessionId = await this.lyriaRealtime.startSession({
                trackId: data.trackId,
                owner,
                bpm: data.bpm,
                key: typeof data.key === 'string' ? data.key : undefined,
                density: data.density,
                brightness: data.brightness,
            });

            // A disconnect can cancel a service session while provider setup
            // is still awaiting. Never map or acknowledge that session.
            if (client.connected === false) {
                try {
                    this.lyriaRealtime.stopSession(sessionId, owner);
                } catch {
                    // Disconnect cleanup may already have removed the session.
                }
                return;
            }

            const state = this.lyriaRealtime.getSessionState(sessionId, owner);
            if (!state || !state.isActive) {
                this.emitRealtimeError(client, 'OPERATION_FAILED');
                return;
            }

            // Map session to this client for targeted audio delivery
            this.sessionClients.set(sessionId, client.id);

            client.emit('realtime:started', {
                sessionId,
                available: true,
            });
        } catch (error) {
            if (client.connected === false) return;
            if (error instanceof LyriaRealtimeUnavailableError) {
                this.emitRealtimeUnavailable(client, error.message);
                return;
            }
            this.logger.error(`Failed to start realtime session: ${error instanceof Error ? error.message : 'unknown error'}`);
            this.emitRealtimeError(client, 'OPERATION_FAILED');
        }
    }

    private requireOwnedRealtimeSession(
        client: Socket,
        data: RealtimeSessionPayload,
    ): RealtimeSessionOwner | null {
        const owner = this.getRealtimeOwner(client);
        if (!owner) {
            this.emitRealtimeError(client, 'AUTH_REQUIRED');
            return null;
        }
        if (!this.isValidRealtimeString(data?.sessionId)) {
            this.emitRealtimeError(client, 'INVALID_REQUEST');
            return null;
        }
        if (this.sessionClients.get(data.sessionId) !== client.id) {
            if (!this.lyriaRealtime.isAvailable()) {
                this.emitRealtimeUnavailable(client);
                return null;
            }
            this.emitRealtimeError(client, 'SESSION_ACCESS_DENIED');
            return null;
        }
        return owner;
    }

    private handleRealtimeSessionError(client: Socket, action: string, error: unknown): void {
        this.logger.warn(`Realtime ${action} failed for ${client.id}: ${error instanceof Error ? error.message : 'unknown error'}`);
        if (error instanceof LyriaRealtimeUnavailableError) {
            this.emitRealtimeUnavailable(client, error.message);
            return;
        }
        this.emitRealtimeError(client, 'SESSION_ACCESS_DENIED');
    }

    @SubscribeMessage('realtime:control')
    async handleRealtimeControl(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: RealtimeSessionPayload & { bpm?: number; key?: string; density?: number; brightness?: number },
    ) {
        const owner = this.requireOwnedRealtimeSession(client, data);
        if (!owner) return;

        try {
            await this.lyriaRealtime.updateControls(data.sessionId as string, owner, {
                bpm: data.bpm,
                key: data.key,
                density: data.density,
                brightness: data.brightness,
            });
        } catch (error) {
            this.handleRealtimeSessionError(client, 'control', error);
        }
    }

    @SubscribeMessage('realtime:stop')
    async handleRealtimeStop(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: RealtimeSessionPayload,
    ) {
        const owner = this.requireOwnedRealtimeSession(client, data);
        if (!owner) return;

        try {
            this.logger.log(`Realtime stop request: sessionId=${data.sessionId}`);
            this.lyriaRealtime.stopSession(data.sessionId as string, owner);
            this.sessionClients.delete(data.sessionId as string);
            client.emit('realtime:stopped', { sessionId: data.sessionId });
        } catch (error) {
            this.handleRealtimeSessionError(client, 'stop', error);
        }
    }

    @SubscribeMessage('realtime:record-start')
    async handleRecordStart(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: RealtimeSessionPayload,
    ) {
        const owner = this.requireOwnedRealtimeSession(client, data);
        if (!owner) return;

        try {
            this.lyriaRealtime.startRecording(data.sessionId as string, owner);
            client.emit('realtime:recording', { sessionId: data.sessionId, isRecording: true });
        } catch (error) {
            this.handleRealtimeSessionError(client, 'record start', error);
        }
    }

    @SubscribeMessage('realtime:record-stop')
    async handleRecordStop(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: RealtimeSessionPayload,
    ) {
        const owner = this.requireOwnedRealtimeSession(client, data);
        if (!owner) return;

        try {
            const wavBuffer = this.lyriaRealtime.stopRecording(data.sessionId as string, owner);
            // Send the WAV data back as base64
            client.emit('realtime:recorded', {
                sessionId: data.sessionId,
                audio: wavBuffer.toString('base64'),
                format: 'wav',
                sampleRate: 48000,
            });
        } catch (error) {
            this.handleRealtimeSessionError(client, 'record stop', error);
        }
    }
}
