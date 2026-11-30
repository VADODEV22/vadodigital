import { headers } from "next/headers";
import { Wordmark } from "./components/Wordmark.tsx";
import { RatesChecker } from "./components/RatesChecker.tsx";
import { isCountryCode } from "../lib/countries.ts";

export default async function Home() {
  const h = await headers();
  const raw = h.get("x-vercel-ip-country") ?? "";
  const guess = isCountryCode(raw) ? raw.toUpperCase() : null;

  return (
    <>
      <header className="hero">
        <div className="hero-art" aria-hidden="true" />
        <nav className="nav">
          <a className="nav-logo" href="/"><Wordmark color="#fff" /></a>
          <a className="nav-link" href="#rates">Check rates</a>
        </nav>
        <div className="hero-copy">
          <h1>
            <span className="h1-soft">Load once.</span>
            <span>Stay connected anywhere.</span>
          </h1>
          <p className="lede">
            Vado is a mobile data account you fund from your wallet. One eSIM, charged per megabyte, and
            nothing expires.
          </p>
          <div className="hero-actions">
            <a className="btn btn-white" href="#rates">Check your rates</a>
            <a className="btn btn-outline" href="https://x.com/vadodigital" rel="noopener">Follow @vadodigital</a>
          </div>
        </div>
      </header>

      <main>
        <section id="rates" className="band">
          <div className="wrap split">
            <div>
              <h2>What data costs where you are</h2>
              <p className="band-lede">
                You pay for the megabytes you use and nothing else. Prices depend on the country and the
                network your phone joins.
              </p>
            </div>
            <RatesChecker guess={guess} />
          </div>
        </section>

        <section className="band band-tint">
          <div className="wrap">
            <h2>How it works</h2>
            <ol className="steps">
              <li><span><strong>Connect your wallet.</strong> No email and no card.</span></li>
              <li><span><strong>Load a balance in USDG.</strong> Any amount from a couple of dollars.</span></li>
              <li><span><strong>Install your eSIM with one tap.</strong> You only do this once.</span></li>
              <li><span><strong>Turn it on when you land.</strong> Data comes off your balance as you use it.</span></li>
            </ol>
          </div>
        </section>

        <section className="band">
          <div className="wrap claims">
            <div>
              <h3>Nothing expires.</h3>
              <p>What you don't use stays in your account for the next country, or next year.</p>
            </div>
            <div>
              <h3>No card needed.</h3>
              <p>You pay from your wallet. That's the whole signup.</p>
            </div>
            <div>
              <h3>Send data like a token.</h3>
              <p>Drop data to any wallet address. They claim it and get their own eSIM.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <div className="foot-logo"><Wordmark color="#fff" /></div>
          <p>Launching soon on Robinhood Chain.</p>
          <p className="foot-note">
            Network access comes through carrier partners, so your phone shows the local network's name.
          </p>
          <a href="https://x.com/vadodigital" rel="noopener">@vadodigital on X</a>
        </div>
      </footer>
    </>
  );
}
