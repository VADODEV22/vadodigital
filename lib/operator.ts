// The auto top-up operator: a small hot wallet that can only ask VadoPay to pull
// a refill a user has already agreed to. It can't move funds anywhere else.
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { erc20Abi, vadoPayAbi, vadoSavingsAbi, vadoFamilyAbi } from "./abi.ts";
import { MAINNET } from "./chain.ts";
import { DEPLOYMENT } from "./deployment.ts";
import { paymentFromTx, publicClient } from "./onchain.ts";
import type { RefillChain } from "./refill.ts";

function account() {
  const key = process.env.OPERATOR_PRIVATE_KEY?.trim();
  if (!key) return null;
  try {
    return privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as Hex);
  } catch {
    return null;
  }
}

export function operatorAddress(): `0x${string}` | null {
  return account()?.address ?? null;
}

/** Whether the operator wallet has enough ETH to send a top-up. Null if it isn't set up or the chain can't be read. */
export async function operatorGas(): Promise<{ address: `0x${string}`; wei: bigint; ok: boolean } | null> {
  const address = operatorAddress();
  if (!address) return null;
  try {
    const wei = await publicClient().getBalance({ address });
    // a pull costs a small fraction of this; below it we'd rather warn than fail mid-sweep
    return { address, wei, ok: wei >= 20_000_000_000_000n };
  } catch {
    return null;
  }
}

export function refillChain(): RefillChain | null {
  const acct = account();
  if (!acct) return null;
  const pub = publicClient();
  const rpc = process.env.RPC_URL ?? MAINNET.rpcUrl;
  const chain = { id: MAINNET.id, name: MAINNET.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } } as const;
  const wal = createWalletClient({ account: acct, chain, transport: http(rpc) });
  const pay = { address: DEPLOYMENT.vadoPay, abi: vadoPayAbi } as const;
  return {
    async rule(wallet) {
      const user = wallet as `0x${string}`;
      const [r, room] = await Promise.all([
        pub.readContract({ ...pay, functionName: "autoRefill", args: [user] }),
        pub.readContract({ ...pay, functionName: "refillRoom", args: [user] }),
      ]);
      return { amountUnits: r[0], roomUnits: room };
    },
    async spendable(wallet) {
      const user = wallet as `0x${string}`;
      const [bal, allowance] = await Promise.all([
        pub.readContract({ address: DEPLOYMENT.usdg, abi: erc20Abi, functionName: "balanceOf", args: [user] }),
        pub.readContract({ address: DEPLOYMENT.usdg, abi: erc20Abi, functionName: "allowance", args: [user, DEPLOYMENT.vadoPay] }),
      ]);
      return bal < allowance ? bal : allowance;
    },
    async pull(wallet) {
      const hash = await wal.writeContract({ ...pay, functionName: "pull", args: [wallet as `0x${string}`] });
      await pub.waitForTransactionReceipt({ hash });
      return paymentFromTx(hash);
    },
  };
}

/** The operator's view of the savings contract, for turning interest into data. */
export function savingsChain(): import("./savings.ts").SavingsChain | null {
  const acct = account();
  if (!acct || !DEPLOYMENT.vadoSavings) return null;
  const pub = publicClient();
  const rpc = process.env.RPC_URL ?? MAINNET.rpcUrl;
  const chain = { id: MAINNET.id, name: MAINNET.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } } as const;
  const wal = createWalletClient({ account: acct, chain, transport: http(rpc) });
  const save = { address: DEPLOYMENT.vadoSavings, abi: vadoSavingsAbi } as const;
  const user = (w: string) => w as `0x${string}`;
  return {
    shares: (w) => pub.readContract({ ...save, functionName: "sharesOf", args: [user(w)] }),
    earned: (w) => pub.readContract({ ...save, functionName: "earned", args: [user(w)] }),
    keep: (w) => pub.readContract({ ...save, functionName: "keepInterest", args: [user(w)] }),
    minTopUp: () => pub.readContract({ address: DEPLOYMENT.vadoPay, abi: vadoPayAbi, functionName: "minTopUp" }),
    async harvest(w) {
      const hash = await wal.writeContract({ ...save, functionName: "harvest", args: [user(w)] });
      await pub.waitForTransactionReceipt({ hash });
      return paymentFromTx(hash);
    },
  };
}

export function familyChain(): import("./family.ts").FamilyChain | null {
  const acct = account();
  if (!acct || !DEPLOYMENT.vadoFamily) return null;
  const pub = publicClient();
  const rpc = process.env.RPC_URL ?? MAINNET.rpcUrl;
  const chain = { id: MAINNET.id, name: MAINNET.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } } as const;
  const wal = createWalletClient({ account: acct, chain, transport: http(rpc) });
  const fam = { address: DEPLOYMENT.vadoFamily, abi: vadoFamilyAbi } as const;
  const a = (w: string) => w as `0x${string}`;
  return {
    members: async (p) => [...(await pub.readContract({ ...fam, functionName: "membersOf", args: [a(p)] }))],
    async rule(p, m) {
      const [r, room] = await Promise.all([
        pub.readContract({ ...fam, functionName: "memberOf", args: [a(p), a(m)] }),
        pub.readContract({ ...fam, functionName: "room", args: [a(p), a(m)] }),
      ]);
      return { amountUnits: r[0], roomUnits: room };
    },
    async spendable(p) {
      const [bal, allowance] = await Promise.all([
        pub.readContract({ address: DEPLOYMENT.usdg, abi: erc20Abi, functionName: "balanceOf", args: [a(p)] }),
        pub.readContract({ address: DEPLOYMENT.usdg, abi: erc20Abi, functionName: "allowance", args: [a(p), DEPLOYMENT.vadoFamily!] }),
      ]);
      return bal < allowance ? bal : allowance;
    },
    async topUp(p, m) {
      const hash = await wal.writeContract({ ...fam, functionName: "topUp", args: [a(p), a(m)] });
      await pub.waitForTransactionReceipt({ hash });
      return paymentFromTx(hash);
    },
  };
}
