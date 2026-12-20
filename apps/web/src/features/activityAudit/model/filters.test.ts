import { describe, expect, it } from "vitest";
import {
  buildExportQuery,
  buildListQuery,
  defaultActivityDraft,
  draftToFilterParams,
  localInputToUtcIso,
  utcPresetInputs,
  validateActivityDraft,
} from "./filters";

describe("activityAudit filters", () => {
  it("converts datetime-local input to strict UTC RFC3339 and computes presets", () => {
    expect(localInputToUtcIso("2026-12-20T15:30")).toBe("2026-12-20T15:30:00Z");
    expect(localInputToUtcIso("2026-02-30T10:00")).toBeNull();
    const fixed = new Date("2026-12-20T12:34:56Z");
    expect(utcPresetInputs(7, fixed)).toEqual({ fromLocal: "2026-12-13T12:34", toLocal: "2026-12-20T12:34" });
  });

  it("validates 24-hex IDs, q length/control chars, leap years, single-sided from, and <= 366 day window", () => {
    const fixedNow = new Date("2026-12-20T12:00:00Z");
    expect(validateActivityDraft(defaultActivityDraft(), fixedNow).valid).toBe(true);
    expect(validateActivityDraft({ ...defaultActivityDraft(), userId: "not-hex" }, fixedNow).userIdError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), targetUserId: "123" }, fixedNow).targetUserIdError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), courseId: "zzzzzzzzzzzzzzzzzzzzzzzz" }, fixedNow).courseIdError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), q: "a".repeat(101) }, fixedNow).qError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), q: "bad\u0007" }, fixedNow).qError).toBeTruthy();
    // Leap year valid vs invalid
    expect(localInputToUtcIso("2024-02-29T10:00")).toBe("2024-02-29T10:00:00Z");
    expect(localInputToUtcIso("2026-02-29T10:00")).toBeNull();
    // Exact 366-day boundary allowed vs 366d + 1m rejected
    expect(
      validateActivityDraft(
        { ...defaultActivityDraft(), fromLocal: "2025-12-19T12:00", toLocal: "2026-12-20T12:00" },
        fixedNow,
      ).valid,
    ).toBe(true);
    expect(
      validateActivityDraft(
        { ...defaultActivityDraft(), fromLocal: "2025-12-19T11:59", toLocal: "2026-12-20T12:00" },
        fixedNow,
      ).dateError,
    ).toBeTruthy();
    // Single-sided from in future or >366d ago rejected
    expect(validateActivityDraft({ ...defaultActivityDraft(), fromLocal: "2026-12-20T13:00" }, fixedNow).dateError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), fromLocal: "2025-12-18T12:00" }, fixedNow).dateError).toBeTruthy();
    expect(validateActivityDraft({ ...defaultActivityDraft(), fromLocal: "2026-12-01T00:00" }, fixedNow).valid).toBe(true);
    expect(
      validateActivityDraft(
        { ...defaultActivityDraft(), fromLocal: "2026-12-20T10:00", toLocal: "2026-12-20T10:00" },
        fixedNow,
      ).dateError,
    ).toBeTruthy();
  });

  it("reuses pagination window across all pages (including returning to page 1) and export", () => {
    const pinned = { from: "2026-11-20T00:00:00.000Z", to: "2026-12-20T00:00:00.000Z" };
    const filters = draftToFilterParams({ ...defaultActivityDraft(), q: "course" });
    expect(buildListQuery(filters, 1, 20, undefined)).toEqual({ q: "course", from: undefined, to: undefined, page: 1, pageSize: 20 });
    expect(buildListQuery(filters, 2, 20, pinned)).toEqual({ q: "course", from: pinned.from, to: pinned.to, page: 2, pageSize: 20 });
    expect(buildListQuery(filters, 1, 20, pinned)).toEqual({ q: "course", from: pinned.from, to: pinned.to, page: 1, pageSize: 20 });
    expect(buildExportQuery(filters, "csv", pinned)).toEqual({ q: "course", from: pinned.from, to: pinned.to, format: "csv" });
  });
});
