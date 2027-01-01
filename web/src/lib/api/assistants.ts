import { apiRequest } from "./core";

// ---------------------------------------------------------------------------
// Assistant sign-in (#2807, ADR-TE-9): consent and Connected assistants.

export type AssistantScopeDetail = { scope: string; label: string; description: string };

export type AssistantSignInRequest = {
  uid: string;
  client: { id: string; name: string; redirectHost: string | null; verified: boolean };
  scopes: AssistantScopeDetail[];
  staysConnected: boolean;
  expiresAt: string;
};

/**
 * #3004: who the person is after "Continue with Claude". `linked`: their
 * Claude account signs them in; `email`: an account has their Claude email and
 * they sign in to it to link; `new`: they create a Resonate account to finish.
 */
export type ClaudeSignInMatch = "linked" | "email" | "new";

export type AssistantSignInRequestWithClaude = AssistantSignInRequest & {
  claude: { match: ClaudeSignInMatch; email: string | null; name: string | null };
};

export type ConnectedAssistant = {
  id: string;
  clientName: string;
  redirectHost: string | null;
  scopes: AssistantScopeDetail[];
  connectedAt: string;
  lastUsedAt: string | null;
  /** #2810: present when the assistant may read the taste summary. */
  taste?: { sharing: boolean; lastReadAt: string | null } | null;
};

/** #2810: exactly what an assistant with taste summary access receives. */
export type AssistantTasteSummary = {
  schemaVersion: string;
  summary: string;
  genres: string[];
  moods: string[];
  energy: "low" | "medium" | "high" | null;
  recentDiscoveries: number;
  tasteMemory: "on" | "off";
};

export async function getAssistantTastePreview(token: string): Promise<AssistantTasteSummary> {
  return apiRequest<AssistantTasteSummary>("/assistant-auth/taste-preview", {}, token);
}

export async function setAssistantTasteSharing(token: string, id: string, enabled: boolean): Promise<{ sharing: boolean }> {
  return apiRequest<{ sharing: boolean }>(
    `/assistant-auth/connections/${encodeURIComponent(id)}/taste`,
    { method: "PATCH", body: JSON.stringify({ enabled }) },
    token,
  );
}

export async function getAssistantSignInRequest(token: string, uid: string): Promise<AssistantSignInRequest> {
  return apiRequest<AssistantSignInRequest>(`/assistant-auth/interactions/${encodeURIComponent(uid)}`, {}, token);
}

export async function answerAssistantSignInRequest(
  token: string,
  uid: string,
  answer: "allow" | "cancel",
  /** #3004: links the Claude account the person continued with, when it is theirs. */
  claudeTicket?: string | null,
): Promise<{ redirectTo: string }> {
  return apiRequest<{ redirectTo: string }>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/${answer}`,
    {
      method: "POST",
      ...(answer === "allow" && claudeTicket ? { body: JSON.stringify({ claudeTicket }) } : {}),
    },
    token,
  );
}

/** #3004: the request after "Continue with Claude"; the one-time ticket stands in for a Resonate session. */
export async function getAssistantSignInRequestWithClaude(
  uid: string,
  ticket: string,
): Promise<AssistantSignInRequestWithClaude> {
  return apiRequest<AssistantSignInRequestWithClaude>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/claude?ticket=${encodeURIComponent(ticket)}`,
    {},
    null,
  );
}

/** #3004: Allow or Cancel for a person whose linked Claude account signed them in. */
export async function answerAssistantSignInRequestWithClaude(
  uid: string,
  ticket: string,
  answer: "allow" | "cancel",
): Promise<{ redirectTo: string }> {
  return apiRequest<{ redirectTo: string }>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/claude/${answer}`,
    { method: "POST", body: JSON.stringify({ ticket }) },
    null,
  );
}

export async function listConnectedAssistants(
  token: string,
): Promise<{ available: boolean; connections: ConnectedAssistant[] }> {
  return apiRequest<{ available: boolean; connections: ConnectedAssistant[] }>("/assistant-auth/connections", {}, token);
}

export async function disconnectAssistant(token: string, id: string): Promise<{ disconnected: boolean }> {
  return apiRequest<{ disconnected: boolean }>(
    `/assistant-auth/connections/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    token,
  );
}
