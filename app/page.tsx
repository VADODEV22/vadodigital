import { headers } from "next/headers";
import { HeroMap } from "./components/HeroMap.tsx";
import { Nav } from "./components/Nav.tsx";
import { RatesChecker } from "./components/RatesChecker.tsx";
import { SimMark } from "./components/SimMark.tsx";
import { isCountryCode } from "../lib/countries.ts";

export default async function Home() {
  const h = await headers();
  const raw = h.get("x-vercel-ip-country") ?? "";
  const guess = isCountryCode(raw) ? raw.toUpperCase() : null;

  return (
    <>
      <Nav />
      <header className="hero">
        <div className="hero-top">
          <h1>
            <span className="h1-soft">Load once.</span>
            <span>Stay connected anywhere.</span>
          </h1>
          <div className="hero-side">
            <p className="lede">
              Vado is a mobile data account you fund from your wallet. One eSIM, charged per megabyte, and
              nothing expires.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="/app">Get your eSIM</a>
              <a className="btn btn-outline" href="#rates">Check your rates</a>
            </div>
          </div>
        </div>
        <div className="hero-map">
          <HeroMap guess={guess} />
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

        <section className="band band-stone">
          <div className="wrap">
            <h2>Four steps, then you're online</h2>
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
              <p>Drop data to any wallet address. They sign in and their eSIM is waiting.</p>
            </div>
          </div>
        </section>

        <section className="band band-stone">
          <div className="wrap ask">
            <h2>Before you buy</h2>
            <div className="faq">
              <details open>
                <summary>Is my balance data or money?</summary>
                <p>Money. You load dollars, and data is charged per megabyte at the price of the country and network you're on. $10 is about 4.6 GB on the cheapest networks in Nigeria. The app shows your balance in GB for wherever you are.</p>
              </details>
              <details>
                <summary>Do I need to turn on Data Roaming?</summary>
                <p>Yes, for the Vado line only. Your eSIM connects through local networks in every country, including your own, so it needs roaming on to work. It costs nothing extra. The price you see is the full price.</p>
              </details>
              <details>
                <summary>What network name will my phone show?</summary>
                <p>The local network you're connected to, like Airtel or Vodafone. Vado doesn't appear as a carrier name.</p>
              </details>
              <details>
                <summary>Does my balance expire?</summary>
                <p>No. What you don't use stays in your account for the next trip.</p>
              </details>
              <details>
                <summary>What do I need to get started?</summary>
                <p>A phone that supports eSIM and isn't locked to a carrier, and a crypto wallet with USDG on Robinhood Chain. You can also pay with a Robinhood stock token.</p>
              </details>
            </div>
          </div>
        </section>

        <section className="cta">
          <div className="wrap cta-in">
            <p className="cta-line">One eSIM. One balance. Every trip after this one.</p>
            <a className="btn btn-paper" href="/app">Get your eSIM</a>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <SimMark size={40} />
          <p>Built on Robinhood Chain.</p>
          <p className="foot-note">
            Network access comes through carrier partners, so your phone shows the local network's name.
          </p>
          <a href="https://x.com/vadodigital" rel="noopener">@vadodigital on X</a>
        </div>
      </footer>
    </>
  );
}
