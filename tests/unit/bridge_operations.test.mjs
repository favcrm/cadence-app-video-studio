import { describe, expect, test } from "bun:test";
import { operationInventory } from "../../scripts/screen_inputs.mjs";
import { admitted } from "../../src/bridge/channel.ts";
import { CALL_FIELDS } from "../../src/bridge/services.ts";

describe("video-studio bridge operation admission", () => {
  test("operationInventory includes screen.route.patch alongside records and brands verbs", () => {
    const ops = operationInventory();
    expect(ops).toEqual([
      "records.list",
      "records.show",
      "records.create",
      "records.update",
      "records.batch",
      "brands.list",
      "brands.show",
      "screen.route.patch",
    ]);
  });

  test("screen.route.patch uses closed host fields without params", () => {
    expect(CALL_FIELDS["screen.route.patch"]).toEqual([
      "section",
      "view",
      "record_id",
      "segment_id",
      "replace",
    ]);
  });

  test("admitted checks host-granted actions honestly including screen.route.patch", () => {
    expect(admitted("screen.route.patch", ["records.list", "screen.route.patch"])).toBe(true);
    expect(admitted("screen.route.patch", ["records.list"])).toBe(false);
    expect(admitted("brands.list", ["brands.list", "brands.show"])).toBe(true);
    expect(admitted("records.batch", [])).toBe(false);
  });
});
