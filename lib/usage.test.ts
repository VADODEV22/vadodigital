import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyUse, recordUsage } from "./usage.ts";

test("one point per day, latest look wins, oldest days drop off", () => {
  let p = recordUsage([], "2026-11-29", 0.5);
  p = recordUsage(p, "2026-11-30", 1.2);
  p = recordUsage(p, "2026-11-30", 1.9);
  assert.deepEqual(p, [{ d: "2026-11-29", used: 0.5 }, { d: "2026-11-30", used: 1.9 }]);
  let many = [] as ReturnType<typeof recordUsage>;
  for (let i = 0; i < 70; i++) many = recordUsage(many, `2026-01-${String(i).padStart(3, "0")}`, i);
  assert.equal(many.length, 60);
  assert.equal(many[0]?.used, 10);
});

test("daily use is the difference between days and never negative", () => {
  const days = dailyUse([{ d: "a", used: 0.5 }, { d: "b", used: 1.9 }, { d: "c", used: 1.9 }, { d: "d", used: 1.0 }]);
  assert.deepEqual(days.map((x) => x.usd), [0.5, 1.4, 0, 0]);
});
