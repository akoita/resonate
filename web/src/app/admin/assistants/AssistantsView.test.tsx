/**
 * #2863: the connected assistants page, rendered state by state. Counts only:
 * the view has no listener id to show.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminAssistantRow, AdminAssistantsOverview } from "../../../lib/api";
import AssistantsView, { errorRate, isIdle, type AssistantsViewProps } from "./AssistantsView";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

function row(patch: Partial<AdminAssistantRow> = {}): AdminAssistantRow {
  return {
    clientId: "client-claude",
    name: "Claude",
    redirectHosts: ["claude.ai"],
    registeredAt: "2026-12-01T10:00:00.000Z",
    listeners: 3,
    endedConnections: 1,
    scopes: [
      { scope: "catalog:read", label: "Browse the catalog", listeners: 3 },
      { scope: "playback", label: "Play on your devices", listeners: 2 },
    ],
    connectedAt: { first: "2026-12-01T11:00:00.000Z", last: "2026-12-02T11:00:00.000Z" },
    lastUsedAt: "2026-12-03T03:00:00.000Z",
    totals: { calls: 40, errors: 2, refused: 1 },
    tools: [
      { tool: "catalog.search", calls: 30, errors: 2, refused: 0 },
      { tool: "playback.play", calls: 10, errors: 0, refused: 1 },
    ],
    ...patch,
  };
}

function overview(assistants: AdminAssistantRow[]): AdminAssistantsOverview {
  return {
    windowDays: 30,
    generatedAt: "2026-12-03T04:00:00.000Z",
    totals: { registered: assistants.length, withListeners: 1, listeners: 3, connections: 3, calls: 40, errors: 2, refused: 1 },
    truncated: false,
    assistants,
  };
}

const idle = row({
  clientId: "client-idle",
  name: "Idle",
  listeners: 0,
  endedConnections: 0,
  scopes: [],
  totals: { calls: 0, errors: 0, refused: 0 },
  tools: [],
});

function render(patch: Partial<AssistantsViewProps> = {}) {
  const props: AssistantsViewProps = {
    state: { status: "ready", overview: overview([row(), idle]) },
    windowDays: 30,
    showIdle: false,
    canRevoke: true,
    busyClientId: null,
    success: null,
    error: null,
    onWindowChange: vi.fn(),
    onShowIdleChange: vi.fn(),
    onRevoke: vi.fn(),
    onRetry: vi.fn(),
    ...patch,
  };
  return renderToStaticMarkup(<AssistantsView {...props} />);
}

describe("AssistantsView (#2863)", () => {
  it("shows each assistant in use with listeners, permissions and tool calls", () => {
    const html = render();
    expect(html).toContain("Connected assistants");
    expect(html).toContain("Claude");
    expect(html).toContain("claude.ai");
    expect(html).toContain("Browse the catalog · 3");
    expect(html).toContain("Play on your devices · 2");
    expect(html).toContain("catalog.search");
    expect(html).toContain("7%");
    expect(html).toContain("Revoke for everyone");
  });

  it("hides unused registrations until asked", () => {
    expect(render()).not.toContain(">Idle<");
    expect(render()).toContain("1 unused registration is hidden.");
    expect(render({ showIdle: true })).toContain(">Idle<");
  });

  it("gives operators no revoke button", () => {
    expect(render({ canRevoke: false })).not.toContain("Revoke for everyone");
  });

  it("points agent wallets to the users directory", () => {
    expect(render()).toContain('href="/admin/users?role=agent"');
  });

  it("explains an empty page", () => {
    const html = render({ state: { status: "ready", overview: overview([idle]) } });
    expect(html).toContain("No assistant in use");
    expect(render({ state: { status: "ready", overview: overview([]) } })).toContain("No assistants yet");
  });

  it("renders forbidden, loading and error states", () => {
    expect(render({ state: { status: "forbidden" } })).toContain("Admins and operators only");
    expect(render({ state: { status: "loading" } })).toContain("Loading assistants");
    expect(render({ state: { status: "error", message: "Boom" } })).toContain("Assistants could not be loaded");
  });

  it("computes error rates and idleness", () => {
    expect(errorRate(0, 0)).toBe("—");
    expect(errorRate(1000, 1)).toBe("<1%");
    expect(errorRate(40, 2)).toBe("5%");
    expect(isIdle(idle)).toBe(true);
    expect(isIdle(row())).toBe(false);
  });
});
