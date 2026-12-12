import { McpListenerToolsService } from "../modules/mcp/mcp-listener-tools.service";
import { inProcessReplicationGroup } from "../modules/shared/state_replication.service";

/** #2952: the chat queue an assistant fills on one instance is taken on another, once. */
describe("chat queue across instances (#2952)", () => {
  type QueueAccess = {
    setChatQueue(userId: string, entry: { trackIds: string[]; updatedAt: number }): void;
    chatQueueFor(userId: string): string[];
  };

  function instance(member: ReturnType<ReturnType<typeof inProcessReplicationGroup>>) {
    const args: unknown[] = [{}, ...Array(10).fill(undefined), member];
    return new (McpListenerToolsService as unknown as new (...a: unknown[]) => McpListenerToolsService)(...args) as unknown as QueueAccess;
  }

  it("shares queued tracks and the taking of them", () => {
    const member = inProcessReplicationGroup();
    const a = instance(member());
    const b = instance(member());

    a.setChatQueue("user-1", { trackIds: ["t1", "t2"], updatedAt: Date.now() });
    expect(b.chatQueueFor("user-1")).toEqual(["t1", "t2"]);
    expect(b.chatQueueFor("user-2")).toEqual([]);

    const takenAt = Date.now() + 1;
    b.setChatQueue("user-1", { trackIds: [], updatedAt: takenAt });
    expect(a.chatQueueFor("user-1")).toEqual([]);

    // An older copy arriving late never brings taken tracks back.
    a.setChatQueue("user-1", { trackIds: ["t1"], updatedAt: takenAt - 10 });
    expect(b.chatQueueFor("user-1")).toEqual([]);
  });
});
