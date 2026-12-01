import { describe, expect, test } from "bun:test";
import { LOCALE_CATALOG } from "../../src/features/video/localeCatalog.ts";
import { translate } from "../../src/features/video/locale.tsx";

describe("video-studio locale catalog completeness", () => {
  test("en and zh-TW dictionaries have identical keys and non-empty translations", () => {
    const enKeys = Object.keys(LOCALE_CATALOG.en).sort();
    const zhKeys = Object.keys(LOCALE_CATALOG["zh-TW"]).sort();
    expect(zhKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(LOCALE_CATALOG.en[key].trim().length).toBeGreaterThan(0);
      expect(LOCALE_CATALOG["zh-TW"][key].trim().length).toBeGreaterThan(0);
    }
    expect(translate("zh-TW", "brandChip", { slug: "default" })).toBe("品牌：default");
  });
});
