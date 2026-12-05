import { describe, expect, it } from "vitest";
import {
  AircallError,
  MISSING_CREDENTIALS_MESSAGE,
  MissingCredentialsError,
  describeError,
  mapStatusToMessage,
} from "../src/errors.js";

describe("errors", () => {
  it("missing-credentials error uses the exact spec message", () => {
    expect(MISSING_CREDENTIALS_MESSAGE).toBe(
      "Aircall credentials not configured — set AIRCALL_API_ID and AIRCALL_API_TOKEN",
    );
    const err = new MissingCredentialsError();
    expect(err.message).toBe(MISSING_CREDENTIALS_MESSAGE);
    expect(err.name).toBe("MissingCredentialsError");
    expect(err.status).toBeUndefined();
    expect(err).toBeInstanceOf(MissingCredentialsError);
    expect(err).toBeInstanceOf(AircallError);
    expect(err).toBeInstanceOf(Error);
  });

  it("AircallError carries the HTTP status", () => {
    const err = new AircallError("boom", 404);
    expect(err.message).toBe("boom");
    expect(err.status).toBe(404);
    expect(err.name).toBe("AircallError");
  });

  it("maps each failure class to a plain-text message", () => {
    expect(mapStatusToMessage(400)).toMatch(/invalid request/);
    expect(mapStatusToMessage(401)).toMatch(/invalid credentials/);
    expect(mapStatusToMessage(403)).toMatch(/forbidden/);
    expect(mapStatusToMessage(404)).toMatch(/not found/);
    expect(mapStatusToMessage(429)).toMatch(/rate limited/);
    expect(mapStatusToMessage(500)).toMatch(/server error \(500\)/);
    expect(mapStatusToMessage(503)).toMatch(/server error \(503\)/);
    expect(mapStatusToMessage(418)).toMatch(/status 418/);
  });

  it("describeError extracts plain-text messages", () => {
    expect(describeError(new Error("plain"))).toBe("plain");
    expect(describeError("stringy")).toBe("stringy");
  });
});
