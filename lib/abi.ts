export const vadoPayAbi = [
  { type: "function", name: "buySim", stateMutability: "nonpayable", inputs: [{ name: "initialTopUp", type: "uint256" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "topUp", stateMutability: "nonpayable", inputs: [{ name: "amount", type: "uint256" }], outputs: [{ type: "uint256" }] },
  {
    type: "function", name: "topUpFor", stateMutability: "nonpayable",
    inputs: [{ name: "recipient", type: "address" }, { name: "amount", type: "uint256" }, { name: "coverSimFee", type: "bool" }],
    outputs: [{ type: "uint256" }],
  },
  { type: "function", name: "setAutoRefill", stateMutability: "nonpayable", inputs: [{ name: "amount", type: "uint128" }, { name: "windowCap", type: "uint128" }], outputs: [] },
  { type: "function", name: "cancelAutoRefill", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "pull", stateMutability: "nonpayable", inputs: [{ name: "user", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "refillRoom", stateMutability: "view", inputs: [{ name: "user", type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function", name: "autoRefill", stateMutability: "view", inputs: [{ name: "user", type: "address" }],
    outputs: [{ name: "amount", type: "uint128" }, { name: "windowCap", type: "uint128" }, { name: "spentInWindow", type: "uint128" }, { name: "windowStart", type: "uint64" }],
  },
  { type: "function", name: "operator", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "setOperator", stateMutability: "nonpayable", inputs: [{ name: "operator_", type: "address" }], outputs: [] },
  { type: "function", name: "simFee", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "minTopUp", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "paused", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
  {
    type: "event", name: "Payment",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "payer", type: "address", indexed: true },
      { name: "recipient", type: "address", indexed: true },
      { name: "kind", type: "uint8", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
      { name: "simFeePaid", type: "uint256", indexed: false },
    ],
  },
] as const;

export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "s", type: "address" }, { name: "a", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;

export const vadoBatchAbi = [
  { type: "function", name: "sendMany", stateMutability: "nonpayable", inputs: [{ name: "recipients", type: "address[]" }, { name: "amountEach", type: "uint256" }, { name: "coverSimFee", type: "bool" }], outputs: [{ name: "firstId", type: "uint256" }] },
  { type: "event", name: "BatchSent", inputs: [{ name: "sender", type: "address", indexed: true }, { name: "count", type: "uint256", indexed: false }, { name: "amountEach", type: "uint256", indexed: false }, { name: "total", type: "uint256", indexed: false }] },
] as const;
