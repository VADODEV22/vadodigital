// Robinhood Chain network details. Checked 2026-11-30 against Robinhood's docs,
// the Blockscout explorer and the Etherscan token page.

export interface ChainInfo {
  id: number;
  name: string;
  rpcUrl: string;
  explorerUrl: string;
  /** USDG (Global Dollar, 6 decimals). Null where we deploy our own test token. */
  usdg: `0x${string}` | null;
}

export const MAINNET: ChainInfo = {
  id: 4663,
  name: "Robinhood Chain",
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorerUrl: "https://robinhoodchain.blockscout.com",
  usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
};

export const TESTNET: ChainInfo = {
  id: 46630,
  name: "Robinhood Chain Testnet",
  rpcUrl: "https://rpc.testnet.chain.robinhood.com",
  explorerUrl: "https://explorer.testnet.chain.robinhood.com",
  usdg: null,
};

export const USDG_DECIMALS = 6;

export function chainById(id: number): ChainInfo | null {
  return id === MAINNET.id ? MAINNET : id === TESTNET.id ? TESTNET : null;
}
