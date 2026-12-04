import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS, dict, fill, pickLang } from "./i18n.ts";

test("every language keeps the same gaps as English", () => {
  const en = dict("en");
  const gaps = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const { code } of LANGS) {
    const d = dict(code);
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      assert.ok(d[k].length > 0, `${code}.${k} is empty`);
      assert.equal(gaps(d[k]), gaps(en[k]), `${code}.${k}`);
    }
  }
});

test("unknown languages fall back to English", () => {
  assert.equal(pickLang("xx"), "en");
  assert.equal(pickLang(undefined), "en");
  assert.equal(pickLang("ja"), "ja");
  assert.equal(fill("{a} and {b}", { a: 1, b: "two" }), "1 and two");
});
