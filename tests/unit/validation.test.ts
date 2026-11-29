import { describe, expect, it } from "vitest";
import { localEndpoint } from "../../backend/src/emulator";
import { validateBucket } from "../../backend/src/s3";
import english from "../../frontend/src/i18n/locales/en-US.json";
import portuguese from "../../frontend/src/i18n/locales/pt-BR.json";

describe("emulator endpoint", () => {
  it("accepts only the expected loopback and Compose addresses", () => {
    expect(localEndpoint("https://127.0.0.1:9297").origin).toBe("https://127.0.0.1:9297");
    expect(localEndpoint("https://aws-emulator:9297").hostname).toBe("aws-emulator");
    for (const value of ["https://s3.amazonaws.com", "http://127.0.0.1:9297", "https://aws-emulator:443", "https://127.0.0.1:9297/?forward=1"]) {
      expect(() => localEndpoint(value)).toThrow();
    }
  });

  it("rejects invalid and reserved bucket names", () => {
    expect(validateBucket("sbg-lab.01")).toBe("sbg-lab.01");
    expect(() => validateBucket("ab")).toThrow("BucketLength");
    expect(() => validateBucket("Bucket")).toThrow("BucketCharacters");
    expect(() => validateBucket("-bucket")).toThrow("BucketEdges");
    expect(() => validateBucket("127.0.0.1")).toThrow("BucketReserved");
    expect(() => validateBucket("a..b")).toThrow("BucketReserved");
  });

  it("keeps both locale catalogs in sync", () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(portuguese).sort());
    expect(Object.keys(english.errors).sort()).toEqual(Object.keys(portuguese.errors).sort());
    expect(Object.keys(english.regions).sort()).toEqual(Object.keys(portuguese.regions).sort());
  });
});
