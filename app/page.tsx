import { headers } from "next/headers";
import { HeroMap } from "./components/HeroMap.tsx";
import { Nav } from "./components/Nav.tsx";
import { RatesChecker } from "./components/RatesChecker.tsx";
import { SimMark } from "./components/SimMark.tsx";
import { coverageClaim } from "../lib/allrates.ts";
import { isCountryCode } from "../lib/countries.ts";

export default async function Home() {
  const h = await headers();
  const raw = h.get("x-vercel-ip-country") ?? "";
  const guess = isCountryCode(raw) ? raw.toUpperCase() : null;
  const countries = await coverageClaim();

  return (
    <>
      <Nav />
      <header className="hero">
        <div className="hero-top">
          <h1>
            <span className="h1-soft">Land anywhere.</span>
            <span>You're already online.</span>
          </h1>
          <div className="hero-side">
            <p className="lede">
              One eSIM that works in {countries ? `${countries} countries` : "every country you land in"}. Install it once, pay
              from your wallet, and never buy a travel SIM again.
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
        <section className="band">
          <div className="wrap">
            <h2 className="never">
              <span>No airport SIM queue.</span>
              <span>No new eSIM for every country.</span>
              <span>No plan that dies with 2GB left.</span>
            </h2>
            <div className="claims">
              <div>
                <h3>One SIM, no borders.</h3>
                <p>Install it once. Crossing a border takes nothing. Your phone joins a local network and you carry on.</p>
              </div>
              <div>
                <h3>No plans. Nothing expires.</h3>
                <p>No 7 days, no 3GB. You pay for the megabytes you use, and what's left waits for your next trip.</p>
              </div>
              <div>
                <h3>No card. No signup.</h3>
                <p>You pay from your wallet, in USDG or a stock token. That's the whole account.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="rates" className="band band-stone">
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

        <section className="band">
          <div className="wrap">
            <h2>Set it up once. That's it.</h2>
            <ol className="steps">
              <li><span><strong>Connect your wallet.</strong> No email and no card.</span></li>
              <li><span><strong>Load a balance.</strong> Any amount from a couple of dollars, in USDG or a stock token.</span></li>
              <li><span><strong>Install your eSIM with one tap.</strong> You only do this once.</span></li>
              <li><span><strong>Land. You're online.</strong> Data comes off your balance as you use it, in any country.</span></li>
            </ol>
          </div>
        </section>

        <section className="band band-stone">
          <div className="wrap qa">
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
                <summary>Can I pay for someone else's data?</summary>
                <p>Yes. Send data to any wallet address, like sending a token. They sign in and it's waiting for them.</p>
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
            <p className="cta-line">The last SIM you'll ever buy.</p>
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
