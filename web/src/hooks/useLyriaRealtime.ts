"use client";

import { useState, useRef, useCallback, useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { API_BASE } from '../lib/api';
import { useAuth } from '../components/auth/AuthProvider';

export const LYRIA_REALTIME_UNAVAILABLE_CODE = 'REALTIME_UNAVAILABLE' as const;
export const LYRIA_REALTIME_RETIRED_REASON = 'lyria_realtime_retired' as const;
export const LYRIA_REALTIME_UNAVAILABLE_MESSAGE =
  'Live AI music sessions are unavailable because Google retired the Lyria RealTime Live Music endpoint. Manual stem mixing and your saved drafts are unaffected; no credits were used.';

interface RealtimeControls {
  bpm: number;
  key: string;
  density: number;
  brightness: number;
}

export interface UseLyriaRealtimeOptions {
  /** Allow opening a Socket.IO connection for testing stale-client/server retirement flows. */
  allowSocketConnect?: boolean;
}

interface RealtimeErrorPayload {
  code?: string;
  message?: string;
  reason?: string;
  retired?: boolean;
}

export interface UseLyriaRealtimeReturn {
  /** Whether a realtime session is active */
  isStreaming: boolean;
  /** Whether currently recording the session */
  isRecording: boolean;
  /** Whether the Lyria RealTime API is available */
  isAvailable: boolean;
  /** Structured reason when realtime sessions are unavailable */
  unavailableReason: string | null;
  /** Current control values */
  controls: RealtimeControls;
  /** Error message if any */
  error: string | null;
  /** Start a new realtime session */
  start: (trackId: string) => void;
  /** Stop the current session */
  stop: () => void;
  /** Update generation controls */
  updateControls: (update: Partial<RealtimeControls>) => void;
  /** Start recording the session */
  startRecording: () => void;
  /** Stop recording and get WAV audio */
  stopRecording: () => void;
  /** Last recorded audio as base64 WAV */
  recordedAudio: string | null;
}

/**
 * Hook for managing Lyria RealTime interactive generation sessions.
 *
 * Google retired the upstream Live Music endpoint, so this hook defaults to
 * unavailable (`allowSocketConnect = false`) and never dials a live session or
 * triggers another paid render. Existing manual mixing and recordings stay intact.
 */
export function useLyriaRealtime(options: UseLyriaRealtimeOptions = {}): UseLyriaRealtimeReturn {
  const allowSocketConnect = options.allowSocketConnect ?? false;
  const { token } = useAuth();
  const [isStreaming, setIsStreaming] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isAvailable, setIsAvailable] = useState(allowSocketConnect);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(
    allowSocketConnect ? null : LYRIA_REALTIME_RETIRED_REASON,
  );
  const [error, setError] = useState<string | null>(null);
  const [recordedAudio, setRecordedAudio] = useState<string | null>(null);
  const [controls, setControls] = useState<RealtimeControls>({
    bpm: 120,
    key: 'C major',
    density: 50,
    brightness: 50,
  });

  const unavailableRef = useRef(!allowSocketConnect);
  const socketRef = useRef<Socket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);

  // Initialize Web Audio context lazily (requires user gesture)
  const getAudioContext = useCallback(() => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      gainNodeRef.current = audioCtxRef.current.createGain();
      gainNodeRef.current.gain.value = 0.8;
      gainNodeRef.current.connect(audioCtxRef.current.destination);
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  /**
   * Decode a base64 PCM chunk and schedule it for gapless playback.
   * Uses double-buffering: each chunk is scheduled at the end of the previous one.
   */
  const playAudioChunk = useCallback((base64Chunk: string) => {
    const ctx = getAudioContext();
    if (!ctx || !gainNodeRef.current) return;

    try {
      // Decode base64 to raw bytes
      const binaryStr = atob(base64Chunk);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      // Convert interleaved 16-bit stereo PCM to two Float32 channels
      const int16 = new Int16Array(bytes.buffer);
      const samplesPerChannel = int16.length / 2;
      const left = new Float32Array(samplesPerChannel);
      const right = new Float32Array(samplesPerChannel);
      for (let i = 0; i < samplesPerChannel; i++) {
        left[i] = int16[i * 2] / 32768;
        right[i] = int16[i * 2 + 1] / 32768;
      }

      // Create AudioBuffer (48kHz stereo)
      const audioBuffer = ctx.createBuffer(2, samplesPerChannel, 48000);
      audioBuffer.getChannelData(0).set(left);
      audioBuffer.getChannelData(1).set(right);

      // Schedule for gapless playback
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(gainNodeRef.current);

      const now = ctx.currentTime;
      const startTime = Math.max(now, nextPlayTimeRef.current);
      source.start(startTime);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;
    } catch (err) {
      console.error('[LyriaRealtime] Failed to play audio chunk:', err);
    }
  }, [getAudioContext]);

  // Get or create Socket.IO connection
  const getSocket = useCallback(() => {
    if (socketRef.current) return socketRef.current;

    const backendUrl = API_BASE;
    const socket = io(backendUrl, {
      transports: ['websocket', 'polling'],
      auth: { token },
    });

    socket.on('connect', () => {
      if (socketRef.current !== socket) return;
      console.log('[LyriaRealtime] Socket connected');
    });

    socket.on('disconnect', () => {
      if (socketRef.current !== socket) return;
      sessionIdRef.current = null;
      setIsStreaming(false);
      setIsRecording(false);
      if (!unavailableRef.current) {
        setError(null);
      }
    });

    socket.on('realtime:started', (data: { sessionId: string; available: boolean }) => {
      if (socketRef.current !== socket) return;
      if (!data.available) {
        unavailableRef.current = true;
        sessionIdRef.current = null;
        setIsAvailable(false);
        setUnavailableReason(LYRIA_REALTIME_RETIRED_REASON);
        setIsStreaming(false);
        setIsRecording(false);
        setError(LYRIA_REALTIME_UNAVAILABLE_MESSAGE);
        return;
      }
      sessionIdRef.current = data.sessionId;
      setIsStreaming(true);
      setIsAvailable(true);
      setUnavailableReason(null);
      setError(null);
      console.log(`[LyriaRealtime] Session started: ${data.sessionId}`);
    });

    socket.on('realtime:audio', (data: { sessionId: string; chunk: string; timestamp: number }) => {
      if (socketRef.current !== socket || sessionIdRef.current !== data.sessionId) return;
      // Decode base64 PCM and play via Web Audio API
      playAudioChunk(data.chunk);
    });

    socket.on('realtime:stopped', (data: { sessionId: string }) => {
      if (socketRef.current !== socket || sessionIdRef.current !== data.sessionId) return;
      sessionIdRef.current = null;
      setIsStreaming(false);
      setIsRecording(false);
    });

    socket.on('realtime:disconnected', (data: { sessionId: string; reason: string }) => {
      if (socketRef.current !== socket || sessionIdRef.current !== data.sessionId) return;
      console.warn(`[LyriaRealtime] Disconnected: ${data.reason}`);
      sessionIdRef.current = null;
      setIsStreaming(false);
      setIsRecording(false);
      setError(`Disconnected: ${data.reason}`);
    });

    socket.on('realtime:recording', (data: { sessionId: string; isRecording: boolean }) => {
      if (socketRef.current !== socket || sessionIdRef.current !== data.sessionId) return;
      setIsRecording(data.isRecording);
    });

    socket.on('realtime:recorded', (data: { sessionId: string; audio: string }) => {
      if (socketRef.current !== socket || sessionIdRef.current !== data.sessionId) return;
      setRecordedAudio(data.audio);
      setIsRecording(false);
    });

    socket.on('realtime:error', (data: RealtimeErrorPayload) => {
      if (socketRef.current !== socket) return;
      const message = data.message || 'Realtime operation failed';
      if (data.code === LYRIA_REALTIME_UNAVAILABLE_CODE || data.retired) {
        unavailableRef.current = true;
        sessionIdRef.current = null;
        setIsAvailable(false);
        setUnavailableReason(data.reason ?? LYRIA_REALTIME_RETIRED_REASON);
        setIsStreaming(false);
        setIsRecording(false);
        setError(data.message || LYRIA_REALTIME_UNAVAILABLE_MESSAGE);
      } else if (data.code === 'SESSION_ACCESS_DENIED' || data.code === 'AUTH_REQUIRED') {
        sessionIdRef.current = null;
        setIsStreaming(false);
        setIsRecording(false);
        setError(message);
      } else {
        setError(message);
      }
      console.error(`[LyriaRealtime] Error: ${message}`);
    });

    socketRef.current = socket;
    return socket;
  }, [playAudioChunk, token]);


  const start = useCallback((trackId: string) => {
    if (unavailableRef.current) {
      sessionIdRef.current = null;
      setIsAvailable(false);
      setUnavailableReason((prev) => prev ?? LYRIA_REALTIME_RETIRED_REASON);
      setIsStreaming(false);
      setIsRecording(false);
      setError((prev) => prev || LYRIA_REALTIME_UNAVAILABLE_MESSAGE);
      return;
    }

    if (!token) {
      setError('Authentication required');
      return;
    }

    setError(null);
    setRecordedAudio(null);
    const socket = getSocket();
    socket.emit('realtime:start', {
      trackId,
      bpm: controls.bpm,
      key: controls.key,
      density: controls.density,
      brightness: controls.brightness,
    });
    // Initialize audio context on user gesture
    getAudioContext();
    nextPlayTimeRef.current = 0;
  }, [getSocket, getAudioContext, controls, token]);

  const stop = useCallback(() => {
    if (sessionIdRef.current && socketRef.current) {
      socketRef.current.emit('realtime:stop', { sessionId: sessionIdRef.current });
    }
    sessionIdRef.current = null;
    setIsStreaming(false);
    setIsRecording(false);
  }, []);

  const updateControls = useCallback((update: Partial<RealtimeControls>) => {
    setControls(prev => {
      const next = { ...prev, ...update };
      // Send to backend if session is active
      if (sessionIdRef.current && socketRef.current) {
        socketRef.current.emit('realtime:control', {
          sessionId: sessionIdRef.current,
          ...update,
        });
      }
      return next;
    });
  }, []);

  const startRecording = useCallback(() => {
    if (sessionIdRef.current && socketRef.current) {
      socketRef.current.emit('realtime:record-start', { sessionId: sessionIdRef.current });
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (sessionIdRef.current && socketRef.current) {
      socketRef.current.emit('realtime:record-stop', { sessionId: sessionIdRef.current });
    }
  }, []);

  // A token change invalidates the connection and any session it carried.
  // Recreate it lazily only when this hook already had an active socket and
  // realtime sessions are not marked unavailable.
  useEffect(() => {
    const previousSocket = socketRef.current;
    const hadSocket = previousSocket !== null;
    previousSocket?.disconnect();
    if (socketRef.current === previousSocket) {
      socketRef.current = null;
    }
    sessionIdRef.current = null;

    if (hadSocket && token && !unavailableRef.current) {
      getSocket();
    }
  }, [getSocket, token]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (sessionIdRef.current && socketRef.current) {
        socketRef.current.emit('realtime:stop', { sessionId: sessionIdRef.current });
      }
      socketRef.current?.disconnect();
      audioCtxRef.current?.close();
    };
  }, []);

  return {
    isStreaming,
    isRecording,
    isAvailable,
    unavailableReason,
    controls,
    error,
    start,
    stop,
    updateControls,
    startRecording,
    stopRecording,
    recordedAudio,
  };
}
