import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData } from "viem";
import { UNISWAP } from "./chain.ts";
import { hopPath, quoteStock, swapRouterAbi, withSlippage, zapOrder, ZapAction } from "./zap.ts";

const TSLA = "0x1111111111111111111111111111111111111111";
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const ZAP = "0x5F97152E26551d472faF5EE7F197ca949F8FB417";
const ME = "0x2222222222222222222222222222222222222222";

test("slippage allows 1% more, never less than the quote", () => {
  assert.equal(withSlippage(1_000_000n), 1_010_001n);
  assert.ok(withSlippage(1n) > 1n);
});

test("two-hop path runs from USDG back to the token", () => {
  const p = hopPath(TSLA, USDG, 3000, 500).toLowerCase();
  assert.equal(p.length, 2 + (20 + 3 + 20 + 3 + 20) * 2);
  assert.ok(p.startsWith(USDG.toLowerCase()));
  assert.ok(p.endsWith(TSLA.slice(2)));
  assert.ok(p.includes(UNISWAP.weth.slice(2).toLowerCase()));
});

test("picks the cheapest pool and skips ones that don't exist", async () => {
  const pub = {
    simulateContract: async (a: { functionName: string; args: [{ fee: number }] }) => {
      if (a.functionName !== "quoteExactOutputSingle") throw new Error("no pool");
      if (a.args[0].fee === 500) return { result: [900n] };
      if (a.args[0].fee === 3000) return { result: [800n] };
      throw new Error("no pool");
    },
  };
  const q = await quoteStock(pub, TSLA, USDG, 13_000_000n);
  assert.deepEqual(q, { route: { kind: "single", fee: 3000 }, amountIn: 800n });
});

test("no market gives null", async () => {
  const pub = { simulateContract: async () => { throw new Error("no pool"); } };
  assert.equal(await quoteStock(pub, TSLA, USDG, 1n), null);
});

test("order asks for exactly the USDG owed and sends it to the zap", () => {
  const o = zapOrder({
    quote: { route: { kind: "single", fee: 3000 }, amountIn: 1000n }, tokenIn: TSLA, usdg: USDG, zap: ZAP,
    usdgOut: 13_000_000n, action: ZapAction.BuySim, recipient: ME,
  });
  assert.equal(o.amountIn, 1011n);
  assert.equal(o.minUsdgOut, 13_000_000n);
  assert.equal(o.sendToRouter, false);
  assert.equal(o.router, UNISWAP.swapRouter02);
  const d = decodeFunctionData({ abi: swapRouterAbi, data: o.swapData });
  assert.equal(d.functionName, "exactOutputSingle");
  const a = d.args[0] as { recipient: string; amountOut: bigint; amountInMaximum: bigint };
  assert.equal(a.recipient, ZAP);
  assert.equal(a.amountOut, 13_000_000n);
  assert.equal(a.amountInMaximum, 1011n);
});
