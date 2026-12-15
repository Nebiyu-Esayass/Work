import { describe, expect, it } from "vitest";
import { formatPhoneNumber } from "./formatters.js";

describe("formatPhoneNumber", () => {
  it("keeps a fully formatted Ethiopian number unchanged", () => {
    expect(formatPhoneNumber("+251 91 234 5678")).toBe("+251 91 234 5678");
  });

  it("formats a bare national number with a leading zero", () => {
    expect(formatPhoneNumber("0912345678")).toBe("+251 91 234 5678");
  });

  it("formats a number with the country code but no spaces", () => {
    expect(formatPhoneNumber("251912345678")).toBe("+251 91 234 5678");
  });

  it("returns \"0\" for the bare zero input", () => {
    expect(formatPhoneNumber("0")).toBe("0");
  });

  it("returns just the country prefix when only digits beyond it are absent", () => {
    expect(formatPhoneNumber("+251")).toBe("+251");
  });

  it("returns an empty string for empty input", () => {
    expect(formatPhoneNumber("")).toBe("");
  });
});