import type { Metadata } from "next";
import { Wordmark } from "../components/Wordmark.tsx";
import { Dashboard } from "./Dashboard.tsx";

export const metadata: Metadata = { title: "Your Vado account" };

export default function AppPage() {
  return (
    <div className="appshell">
      <header className="appbar">
        <a className="appbar-logo" href="/" aria-label="Vado home"><Wordmark color="#101014" simColor="#2B3FFF" /></a>
      </header>
      <main className="appmain">
        <Dashboard />
      </main>
    </div>
  );
}
