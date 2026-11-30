import type { Metadata } from "next";
import { Dashboard } from "./Dashboard.tsx";

export const metadata: Metadata = { title: "Your Vado account" };

export default function AppPage() {
  return (
    <div className="appshell">
      <Dashboard />
    </div>
  );
}
