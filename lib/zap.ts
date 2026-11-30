// Paying with a stock token: find a Uniswap v3 route from the token to USDG,
// and build the order VadoZap needs. Safe to import in the browser.
import { encodeFunctionData, encodePacked, type Address, type Hex } from "viem";
import { UNISWAP } from "./chain.ts";

export const SLIPPAGE_BPS = 100n; // spend at most 1% more than the quote

const FEES = [100, 500, 3000, 10000] as const;

export type Route =
  | { kind: "single"; fee: number }
  | { kind: "hop"; feeIn: number; feeOut: number }; // token -> WETH -> USDG

export interface StockQuote { route: Route; amountIn: bigint }

export const quoterAbi = [
  {
    type: "function", name: "quoteExactOutputSingle", stateMutability: "nonpayable",
    inputs: [{
      name: "params", type: "tuple", components: [
        { name: "tokenIn", type: "address" }, { name: "tokenOut", type: "address" },
        { name: "amount", type: "uint256" }, { name: "fee", type: "uint24" },
        { name: "sqrtPriceLimitX96", type: "uint160" },
      ],
    }],
    outputs: [
      { name: "amountIn", type: "uint256" }, { name: "sqrtPriceX96After", type: "uint160" },
      { name: "initializedTicksCrossed", type: "uint32" }, { name: "gasEstimate", type: "uint256" },
    ],
  },
  {
    type: "function", name: "quoteExactOutput", stateMutability: "nonpayable",
    inputs: [{ name: "path", type: "bytes" }, { name: "amountOut", type: "uint256" }],
    outputs: [
      { name: "amountIn", type: "uint256" }, { name: "sqrtPriceX96AfterList", type: "uint160[]" },
      { name: "initializedTicksCrossedList", type: "uint32[]" }, { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export const swapRouterAbi = [
  {
    type: "function", name: "exactOutputSingle", stateMutability: "payable",
    inputs: [{
      name: "params", type: "tuple", components: [
        { name: "tokenIn", type: "address" }, { name: "tokenOut", type: "address" },
        { name: "fee", type: "uint24" }, { name: "recipient", type: "address" },
        { name: "amountOut", type: "uint256" }, { name: "amountInMaximum", type: "uint256" },
        { name: "sqrtPriceLimitX96", type: "uint160" },
      ],
    }],
    outputs: [{ name: "amountIn", type: "uint256" }],
  },
  {
    type: "function", name: "exactOutput", stateMutability: "payable",
    inputs: [{
      name: "params", type: "tuple", components: [
        { name: "path", type: "bytes" }, { name: "recipient", type: "address" },
        { name: "amountOut", type: "uint256" }, { name: "amountInMaximum", type: "uint256" },
      ],
    }],
    outputs: [{ name: "amountIn", type: "uint256" }],
  },
] as const;

export const vadoZapAbi = [
  {
    type: "function", name: "zap", stateMutability: "nonpayable",
    inputs: [{
      name: "o", type: "tuple", components: [
        { name: "tokenIn", type: "address" }, { name: "amountIn", type: "uint256" },
        { name: "router", type: "address" }, { name: "sendToRouter", type: "bool" },
        { name: "swapData", type: "bytes" }, { name: "minUsdgOut", type: "uint256" },
        { name: "action", type: "uint8" }, { name: "recipient", type: "address" },
      ],
    }],
    outputs: [{ name: "paymentId", type: "uint256" }],
  },
] as const;

export const ZapAction = { BuySim: 0, TopUp: 1 } as const;

/** The most of the token we let the swap spend for a quote. */
export function withSlippage(amountIn: bigint, bps: bigint = SLIPPAGE_BPS): bigint {
  return (amountIn * (10000n + bps)) / 10000n + 1n;
}

/** Exact-output paths run backwards: what you receive first, what you pay last. */
export function hopPath(tokenIn: Address, usdg: Address, feeIn: number, feeOut: number): Hex {
  return encodePacked(
    ["address", "uint24", "address", "uint24", "address"],
    [usdg, feeOut, UNISWAP.weth, feeIn, tokenIn],
  );
}

type Reader = { simulateContract: (args: any) => Promise<{ result: any }> }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Cheapest way to turn the token into exactly `usdgOut` USDG. Null if there is no market. */
export async function quoteStock(pub: Reader, tokenIn: Address, usdg: Address, usdgOut: bigint): Promise<StockQuote | null> {
  const tries: Promise<StockQuote>[] = [];
  for (const fee of FEES) {
    tries.push(pub.simulateContract({
      address: UNISWAP.quoterV2, abi: quoterAbi, functionName: "quoteExactOutputSingle",
      args: [{ tokenIn, tokenOut: usdg, amount: usdgOut, fee, sqrtPriceLimitX96: 0n }],
    }).then((r) => ({ route: { kind: "single" as const, fee }, amountIn: r.result[0] as bigint })));
  }
  if (tokenIn.toLowerCase() !== UNISWAP.weth.toLowerCase()) {
    for (const feeIn of [500, 3000, 10000]) for (const feeOut of [500, 3000]) {
      tries.push(pub.simulateContract({
        address: UNISWAP.quoterV2, abi: quoterAbi, functionName: "quoteExactOutput",
        args: [hopPath(tokenIn, usdg, feeIn, feeOut), usdgOut],
      }).then((r) => ({ route: { kind: "hop" as const, feeIn, feeOut }, amountIn: r.result[0] as bigint })));
    }
  }
  const done = await Promise.allSettled(tries);
  let best: StockQuote | null = null;
  for (const d of done) {
    if (d.status !== "fulfilled" || d.value.amountIn <= 0n) continue;
    if (!best || d.value.amountIn < best.amountIn) best = d.value;
  }
  return best;
}

/** Call data for SwapRouter02: deliver exactly `usdgOut` to `recipient`, spending at most `maxIn`. */
export function swapData(route: Route, tokenIn: Address, usdg: Address, recipient: Address, usdgOut: bigint, maxIn: bigint): Hex {
  return route.kind === "single"
    ? encodeFunctionData({
        abi: swapRouterAbi, functionName: "exactOutputSingle",
        args: [{ tokenIn, tokenOut: usdg, fee: route.fee, recipient, amountOut: usdgOut, amountInMaximum: maxIn, sqrtPriceLimitX96: 0n }],
      })
    : encodeFunctionData({
        abi: swapRouterAbi, functionName: "exactOutput",
        args: [{ path: hopPath(tokenIn, usdg, route.feeIn, route.feeOut), recipient, amountOut: usdgOut, amountInMaximum: maxIn }],
      });
}

/** The order to hand VadoZap. Unused input comes back to the payer inside the same transaction. */
export function zapOrder(p: {
  quote: StockQuote; tokenIn: Address; usdg: Address; zap: Address;
  usdgOut: bigint; action: number; recipient: Address;
}) {
  const maxIn = withSlippage(p.quote.amountIn);
  return {
    tokenIn: p.tokenIn, amountIn: maxIn, router: UNISWAP.swapRouter02 as Address, sendToRouter: false,
    swapData: swapData(p.quote.route, p.tokenIn, p.usdg, p.zap, p.usdgOut, maxIn),
    minUsdgOut: p.usdgOut, action: p.action, recipient: p.recipient,
  };
}
