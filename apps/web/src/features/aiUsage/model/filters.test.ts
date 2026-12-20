import { describe, expect, it } from "vitest";
import { defaultFilterDraft, draftToQuery, utcPresetRange, validateFilterDraft } from "./filters";

describe("aiUsage filters", () => {
  it("computes UTC preset ranges inclusive of today and exclusive of tomorrow", () => {
    const fixed = new Date("2026-12-20T13:45:00Z");
    expect(utcPresetRange(7, fixed)).toEqual({ from: "2026-12-14", to: "2026-12-21" });
    expect(utcPresetRange(30, fixed)).toEqual({ from: "2026-11-21", to: "2026-12-21" });
    expect(utcPresetRange(90, fixed)).toEqual({ from: "2026-09-22", to: "2026-12-21" });
  });

  it("accepts default blank dates and valid 93-day UTC window", () => {
    expect(validateFilterDraft(defaultFilterDraft()).valid).toBe(true);
    expect(validateFilterDraft({ ...defaultFilterDraft(), from: "2026-09-19", to: "2026-12-21" }).valid).toBe(true);
  });

  it("rejects half-filled dates, from >= to, and ranges > 93 days", () => {
    expect(validateFilterDraft({ ...defaultFilterDraft(), from: "2026-12-14", to: "" }).dateError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), from: "2026-12-20", to: "2026-12-20" }).dateError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), from: "2026-12-21", to: "2026-12-20" }).dateError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), from: "2026-09-18", to: "2026-12-21" }).dateError).toBeTruthy();
  });

  it("validates exact model name rules (no surrounding whitespace, no control chars, <= 128 chars)", () => {
    expect(validateFilterDraft({ ...defaultFilterDraft(), model: "gpt-4o-mini" }).valid).toBe(true);
    expect(validateFilterDraft({ ...defaultFilterDraft(), model: " gpt-4o" }).modelError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), model: "gpt-4o " }).modelError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), model: "gpt-4o\n" }).modelError).toBeTruthy();
    expect(validateFilterDraft({ ...defaultFilterDraft(), model: "a".repeat(129) }).modelError).toBeTruthy();
  });

  it("maps draft to query omitting empty optional fields", () => {
    expect(draftToQuery(defaultFilterDraft(), 1)).toEqual({ groupBy: "day", page: 1, pageSize: 20 });
    expect(
      draftToQuery({ from: "2026-12-14", to: "2026-12-21", courseId: "dddddddddddddddddddddddd", model: "Model-A", groupBy: "course", pageSize: 50 }, 3),
    ).toEqual({
      from: "2026-12-14",
      to: "2026-12-21",
      courseId: "dddddddddddddddddddddddd",
      model: "Model-A",
      groupBy: "course",
      page: 3,
      pageSize: 50,
    });
  });
});
