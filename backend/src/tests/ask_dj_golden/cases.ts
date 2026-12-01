import type { AskDjIntent, AskDjTopic } from "../../modules/agents/ask_dj";

/**
 * Ask the DJ golden cases (#2773). Routing cases must pass with the model off
 * (rules only). Answer cases pin that an unknown fact answers "not known".
 */
export type AskDjRoutingCase = {
  text: string;
  sessionLive: boolean;
  intent: AskDjIntent;
  /** For `ask`: topics that must be present. */
  topics?: AskDjTopic[];
};

export const ASK_DJ_ROUTING_CASES: AskDjRoutingCase[] = [
  // Start a session.
  { text: "something chill for studying", sessionLive: false, intent: "start" },
  { text: "afrobeat for a sunday morning", sessionLive: false, intent: "start" },
  { text: "play some late night jazz", sessionLive: true, intent: "start" },
  { text: "what should I listen to tonight?", sessionLive: false, intent: "start" },
  { text: "can you play something calmer?", sessionLive: true, intent: "steer" },
  // Steer the live session.
  { text: "a bit slower", sessionLive: true, intent: "steer" },
  { text: "more energy", sessionLive: true, intent: "steer" },
  { text: "no more drill", sessionLive: true, intent: "steer" },
  { text: "more like this artist", sessionLive: true, intent: "steer" },
  { text: "fewer vocals", sessionLive: true, intent: "steer" },
  // Without a live session a steer-like sentence starts one.
  { text: "a bit slower", sessionLive: false, intent: "start" },
  // Questions about the playing track.
  { text: "who is this?", sessionLive: true, intent: "ask", topics: ["who"] },
  { text: "what key is this in", sessionLive: true, intent: "ask", topics: ["key"] },
  { text: "how fast is this track?", sessionLive: false, intent: "ask", topics: ["tempo"] },
  { text: "what's the bpm", sessionLive: true, intent: "ask", topics: ["tempo"] },
  { text: "when did this come out?", sessionLive: true, intent: "ask", topics: ["year"] },
  { text: "why did you pick this?", sessionLive: true, intent: "ask", topics: ["why"] },
  { text: "is this AI generated?", sessionLive: true, intent: "ask", topics: ["ai"] },
  { text: "tell me about this song", sessionLive: true, intent: "ask", topics: ["about"] },
  { text: "what album is this from?", sessionLive: true, intent: "ask", topics: ["release"] },
  { text: "can I see them live?", sessionLive: true, intent: "ask", topics: ["show"] },
  { text: "what label put this out?", sessionLive: true, intent: "ask", topics: ["label"] },
  // A question the facts can't answer is left for the model (or a hint).
  { text: "what is her favourite food?", sessionLive: true, intent: "unclear" },
  { text: "do you remember this song?", sessionLive: true, intent: "unclear" },
  { text: "is this a.i.?", sessionLive: true, intent: "ask", topics: ["ai"] },
  { text: "tell me about the label", sessionLive: true, intent: "ask", topics: ["about", "label"] },
  // Steers phrased as questions.
  { text: "can we go slower?", sessionLive: true, intent: "steer" },
  { text: "could you make it calmer?", sessionLive: true, intent: "steer" },
  { text: "more energy?", sessionLive: true, intent: "steer" },
  { text: "how fast is this?", sessionLive: true, intent: "ask", topics: ["tempo"] },
  // Build a playlist from the session.
  { text: "make a playlist from this session", sessionLive: true, intent: "playlist" },
  { text: "save this set as a playlist", sessionLive: true, intent: "playlist" },
  // Playing a playlist is not saving one.
  { text: "put on my workout playlist", sessionLive: true, intent: "start" },
  { text: "start a session from my chill playlist", sessionLive: false, intent: "start" },
  // Remember something about the listener.
  { text: "remember that I don't like drill", sessionLive: true, intent: "remember" },
  { text: "from now on less reggaeton", sessionLive: false, intent: "remember" },
  // Nothing to act on.
  { text: "purple elephants", sessionLive: true, intent: "unclear" },
  { text: "   ", sessionLive: false, intent: "unclear" },
];
