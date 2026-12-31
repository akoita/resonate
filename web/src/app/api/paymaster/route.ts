import { NextRequest, NextResponse } from "next/server";
import { getServerPaymasterTarget, SPONSORSHIP_RPC_METHODS } from "../../../lib/bundlerConfig";

/**
 * Paymaster proxy: forwards the one request that asks the paymaster provider
 * to sponsor an operation. The provider is not the bundler, so sponsoring has
 * its own address (`AA_PAYMASTER`), read when the request arrives.
 *
 * Whether an operation is sponsored is the provider's decision, taken with
 * the backend's fee sponsoring rules. This route only carries the question,
 * and answers 503 when no paymaster is configured: the app then sends the
 * action with the person's own fee money.
 */

const MAX_BODY_BYTES = 256 * 1024;

function refuse(status: number, error: string) {
    return NextResponse.json({ error }, { status });
}

async function proxyPaymaster(req: NextRequest) {
    const target = getServerPaymasterTarget();
    if (!target) return refuse(503, "No paymaster is configured for this environment");

    const body = await req.text();
    if (body.length > MAX_BODY_BYTES) return refuse(413, "Request too large");

    let parsed: unknown;
    let method: unknown;
    try {
        parsed = JSON.parse(body);
        method = parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as { method?: unknown }).method
            : undefined;
    } catch {
        return refuse(400, "Request is not JSON");
    }
    if (typeof method !== "string" || !SPONSORSHIP_RPC_METHODS.includes(method)) {
        return refuse(400, "Only a sponsoring request is accepted here");
    }

    try {
        const response = await fetch(target, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // Written out again from what was read, so the provider sees the
            // one method this route checked and no second reading of the text.
            body: JSON.stringify(parsed),
        });
        return new NextResponse(await response.text(), {
            status: response.status,
            headers: { "Content-Type": response.headers.get("content-type") || "application/json" },
        });
    } catch (error) {
        console.error("[Paymaster Proxy] Request failed:", error instanceof Error ? error.message : "unknown error");
        return refuse(502, "Failed to reach the paymaster");
    }
}

export const POST = proxyPaymaster;
