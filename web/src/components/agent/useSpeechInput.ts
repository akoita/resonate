"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  speechErrorOf,
  speechRecognitionOf,
  transcriptOf,
  type SpeechInputError,
  type SpeechRecognitionLike,
} from "../../lib/speechInput";

const noSubscription = () => () => {};

/**
 * Voice input for one text box (#2774). `supported` is false on the server and in browsers
 * without speech recognition, so the button renders only where it works. Heard words go to
 * `onText` as they arrive; nothing is ever submitted from here.
 */
export function useSpeechInput({ maxLength, lang, onText, onEnd }: {
  maxLength: number;
  /** The language the box is read in, which is not always the page's. */
  lang: string;
  onText: (text: string) => void;
  /** Called when listening stops, so the box can take focus for a check. */
  onEnd?: () => void;
}) {
  const supported = useSyncExternalStore(noSubscription, () => speechRecognitionOf() !== null, () => false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<SpeechInputError | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const handlers = useRef({ onText, onEnd });
  useEffect(() => {
    handlers.current = { onText, onEnd };
  });

  /** Stop and keep what was heard: a final result may still arrive. */
  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  /** Stop and drop anything still to come, for when the text was just sent. */
  const cancel = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onend = null;
    recognitionRef.current = null;
    setListening(false);
    recognition.abort();
  }, []);

  const start = useCallback(() => {
    const Recognition = speechRecognitionOf();
    if (!Recognition || recognitionRef.current) return;
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => handlers.current.onText(transcriptOf(event, maxLength));
    recognition.onerror = (event) => setError(speechErrorOf(event.error));
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      handlers.current.onEnd?.();
    };
    setError(null);
    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch {
      setError("unavailable");
    }
  }, [maxLength, lang]);

  // Leaving the page stops listening; the microphone is never left on.
  useEffect(() => () => recognitionRef.current?.abort(), []);

  return { supported, listening, error, start, stop, cancel };
}
