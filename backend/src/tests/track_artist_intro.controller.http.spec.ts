/** Artist intros (#2795): the HTTP contract of upload, removal, audio and takedown. */
import request from "supertest";
import { ForbiddenException, type INestApplication } from "@nestjs/common";
import { TrackArtistIntroController } from "../modules/catalog/track_artist_intro.controller";
import { TrackArtistIntroService } from "../modules/catalog/track_artist_intro.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const AUDIO = Buffer.from(Array.from({ length: 100 }, (_, i) => i));

const mockIntros = {
  setIntro: jest.fn().mockResolvedValue({ status: "active", durationMs: 8000, updatedAt: "2026-12-01T00:00:00.000Z" }),
  deleteIntro: jest.fn().mockResolvedValue({ removed: true }),
  removeByOperator: jest.fn().mockResolvedValue({ removed: true }),
  getPublicAudio: jest.fn(),
  getOwnerAudio: jest.fn(),
};

describe("TrackArtistIntroController (#2795)", () => {
  let app: INestApplication;
  const token = authToken("user-1");
  const url = "/catalog/releases/rel-1/tracks/trk-1/intro";

  beforeAll(async () => {
    app = await createControllerTestApp(TrackArtistIntroController, [
      { provide: TrackArtistIntroService, useValue: mockIntros },
    ]);
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("upload requires a JWT and forwards the file and the confirmation", async () => {
    await request(app.getHttpServer()).put(url).field("ownVoice", "true").attach("intro", AUDIO, { filename: "intro.webm", contentType: "audio/webm" }).expect(401);
    expect(mockIntros.setIntro).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .put(url)
      .set("Authorization", `Bearer ${token}`)
      .field("ownVoice", "true")
      .attach("intro", AUDIO, { filename: "intro.webm", contentType: "audio/webm" })
      .expect(200);
    const [releaseId, trackId, userId, file, ownVoice] = mockIntros.setIntro.mock.calls[0];
    expect([releaseId, trackId, userId, ownVoice]).toEqual(["rel-1", "trk-1", "user-1", "true"]);
    expect(file).toMatchObject({ mimetype: "audio/webm", size: AUDIO.length });
  });

  it("upload returns the service's 403", async () => {
    mockIntros.setIntro.mockRejectedValueOnce(new ForbiddenException("Not authorized to manage this release"));
    await request(app.getHttpServer()).put(url).set("Authorization", `Bearer ${token}`).field("ownVoice", "true").expect(403);
  });

  it("removal requires a JWT and forwards the target", async () => {
    await request(app.getHttpServer()).delete(url).expect(401);
    await request(app.getHttpServer()).delete(url).set("Authorization", `Bearer ${token}`).expect(200);
    expect(mockIntros.deleteIntro).toHaveBeenCalledWith("rel-1", "trk-1", "user-1");
  });

  it("serves the public audio, with byte ranges, and 404 when there is none", async () => {
    mockIntros.getPublicAudio.mockResolvedValueOnce(null);
    await request(app.getHttpServer()).get("/catalog/tracks/trk-1/intro/audio").expect(404);

    mockIntros.getPublicAudio.mockResolvedValue(AUDIO);
    const full = await request(app.getHttpServer()).get("/catalog/tracks/trk-1/intro/audio").expect(200);
    expect(full.headers["content-type"]).toBe("audio/mpeg");
    expect(full.headers["cache-control"]).toBe("private, max-age=60");
    expect(full.headers["accept-ranges"]).toBe("bytes");

    const part = await request(app.getHttpServer()).get("/catalog/tracks/trk-1/intro/audio").set("Range", "bytes=10-19").expect(206);
    expect(part.headers["content-range"]).toBe("bytes 10-19/100");
    expect(part.headers["content-length"]).toBe("10");

    await request(app.getHttpServer()).get("/catalog/tracks/trk-1/intro/audio").set("Range", "bytes=500-").expect(416);
  });

  it("serves the owner preview only with a JWT", async () => {
    await request(app.getHttpServer()).get(`${url}/audio`).expect(401);
    mockIntros.getOwnerAudio.mockResolvedValueOnce(AUDIO);
    await request(app.getHttpServer()).get(`${url}/audio`).set("Authorization", `Bearer ${token}`).expect(200);
    expect(mockIntros.getOwnerAudio).toHaveBeenCalledWith("rel-1", "trk-1", "user-1");
  });

  it("the operator takedown needs an admin or operator role", async () => {
    const adminUrl = "/catalog/admin/tracks/trk-1/intro";
    await request(app.getHttpServer()).delete(adminUrl).expect(401);
    await request(app.getHttpServer()).delete(adminUrl).set("Authorization", `Bearer ${token}`).expect(403);
    expect(mockIntros.removeByOperator).not.toHaveBeenCalled();
    await request(app.getHttpServer()).delete(adminUrl).set("Authorization", `Bearer ${authToken("op-1", "operator")}`).expect(200);
    expect(mockIntros.removeByOperator).toHaveBeenCalledWith("trk-1");
  });
});
