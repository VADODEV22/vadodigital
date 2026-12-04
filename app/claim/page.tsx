import type { Metadata } from "next";
import { ClaimShell } from "./ClaimShell.tsx";

export const metadata: Metadata = { title: "Get your Vado data", description: "Someone sent you mobile data. Sign in with X to get it." };

// read the app ID when the page is asked for, so a new key needs no rebuild
export const dynamic = "force-dynamic";

export default function ClaimPage() {
  return (
    <div className="appshell claim">
      <ClaimShell appId={process.env.PRIVY_APP_ID ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? null} />
    </div>
  );
}
