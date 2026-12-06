import { describe, expect, it, vi } from "vitest";
import { announceNotificationArrived, onNotificationArrived } from "./notificationEvents";

describe("notification arrived signal", () => {
  it("calls listeners only for the types they asked for, until unsubscribed", () => {
    const target = new EventTarget();
    const onArrived = vi.fn();
    const stop = onNotificationArrived(["waitlist_joined"], onArrived, target);

    announceNotificationArrived("credits_requested", target);
    expect(onArrived).not.toHaveBeenCalled();
    announceNotificationArrived("waitlist_joined", target);
    expect(onArrived).toHaveBeenCalledTimes(1);

    stop();
    announceNotificationArrived("waitlist_joined", target);
    expect(onArrived).toHaveBeenCalledTimes(1);
  });
});
