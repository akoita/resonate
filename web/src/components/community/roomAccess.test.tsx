import { testTranslator } from "../../i18n/testTranslator";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  RoomAccessBadge,
  artistRoomAccessModel,
  campaignRoomAccessModel,
  roomAccessLockedReason,
  roomAccessModelLabel,
} from "./roomAccess";

const tCommunity = testTranslator("Community");

describe("room access classifiers", () => {
  it("maps artist room types to access models", () => {
    expect(artistRoomAccessModel("artist_public")).toBe("open");
    expect(artistRoomAccessModel("artist_holder")).toBe("holder");
  });

  it("maps campaign room types to access models", () => {
    expect(campaignRoomAccessModel("show_campaign_supporter")).toBe("support");
    expect(campaignRoomAccessModel("show_city_demand")).toBe("open");
  });
});

describe("room access vocabulary", () => {
  it("exposes one label and one privacy-forward reason per model", () => {
    expect(roomAccessModelLabel("holder", tCommunity)).toBe("Holder");
    expect(roomAccessModelLabel("support", tCommunity)).toBe("Support");
    expect(roomAccessLockedReason("holder", tCommunity)).toContain("What you own stays private");
    expect(roomAccessLockedReason("support", tCommunity)).toContain("pledge and wallet stay private");
    expect(roomAccessLockedReason("consent", tCommunity)).toContain("Settings");
  });
});

describe("RoomAccessBadge", () => {
  it("renders the model label and a locked modifier", () => {
    const html = renderToStaticMarkup(<RoomAccessBadge model="holder" locked />);
    expect(html).toContain("room-access-badge--holder");
    expect(html).toContain("is-locked");
    expect(html).toContain(">Holder<");
  });

  it("omits the locked modifier when open", () => {
    const html = renderToStaticMarkup(<RoomAccessBadge model="open" />);
    expect(html).toContain("room-access-badge--open");
    expect(html).not.toContain("is-locked");
  });
});
