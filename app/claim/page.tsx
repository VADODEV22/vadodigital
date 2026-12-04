import type { Metadata } from "next";
import { ClaimShell } from "./ClaimShell.tsx";

export const metadata: Metadata = { title: "Get your Vado data", description: "Someone sent you mobile data. Sign in with X to get it." };

export default function ClaimPage() {
  return (
    <div className="appshell claim">
      <ClaimShell appId={process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? null} />
    </div>
  );
}
