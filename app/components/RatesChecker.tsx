"use client";

import { useMemo, useState } from "react";
import { COUNTRY_CODES, countryName } from "../../lib/countries.ts";
import type { PublicQuote } from "../../lib/quote.ts";

type State =
  | { step: "ask" }
  | { step: "pick" }
  | { step: "loading" }
  | { step: "shown"; quote: PublicQuote }
  | { step: "problem"; message: string };

const money = (n: number) => `$${n.toFixed(2)}`;
const gb = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));

export function RatesChecker({ guess }: { guess: string | null }) {
  const [country, setCountry] = useState<string>(guess ?? "");
  const [state, setState] = useState<State>({ step: guess ? "ask" : "pick" });
  const [pack, setPack] = useState(10);

  const options = useMemo(
    () => COUNTRY_CODES.map((c) => ({ code: c, name: countryName(c) })).sort((x, y) => x.name.localeCompare(y.name)),
    [],
  );
  const name = country ? countryName(country) : "";

  async function load(code: string) {
    setCountry(code);
    setState({ step: "loading" });
    try {
      const res = await fetch(`/api/rates?country=${code}`);
      if (res.ok) {
        setState({ step: "shown", quote: (await res.json()) as PublicQuote });
        return;
      }
      const messages: Record<number, string> = {
        404: `We don't have coverage in ${countryName(code)} yet. Try another country.`,
        503: "Live rates aren't connected yet. Nigeria is available as a sample.",
      };
      setState({ step: "problem", message: messages[res.status] ?? "Rates didn't load. Check your connection and try again." });
    } catch {
      setState({ step: "problem", message: "Rates didn't load. Check your connection and try again." });
    }
  }

  const picker = (
    <form
      className="picker"
      onSubmit={(e) => {
        e.preventDefault();
        if (country) void load(country);
      }}
    >
      <label htmlFor="country">Where are you?</label>
      <div className="picker-row">
        <select id="country" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="" disabled>Choose a country</option>
          {options.map((o) => (
            <option key={o.code} value={o.code}>{o.name}</option>
          ))}
        </select>
        <button className="btn btn-solid" type="submit" disabled={!country}>Show rates</button>
      </div>
    </form>
  );

  return (
    <div className="checker" aria-live="polite">
      {state.step === "ask" && (
        <div className="ask">
          <p className="ask-line">Looks like you're in {name}. Is that right?</p>
          <div className="ask-actions">
            <button className="btn btn-solid" onClick={() => void load(country)}>Yes, show rates</button>
            <button className="btn btn-ghost" onClick={() => setState({ step: "pick" })}>Change country</button>
          </div>
        </div>
      )}

      {state.step === "pick" && picker}

      {state.step === "loading" && <p className="ask-line">Getting rates for {name}.</p>}

      {state.step === "problem" && (
        <>
          <p className="problem">{state.message}</p>
          {picker}
        </>
      )}

      {state.step === "shown" && state.quote.cheapest && (
        <div className="result">
          <div className="result-head">
            <p className="result-price">
              {money(state.quote.cheapest.perGbUsd)}
              <span> per GB</span>
            </p>
            <p className="result-where">
              in {name}, on {state.quote.cheapest.operator}
            </p>
          </div>

          <table className="networks">
            <caption>Price by network</caption>
            <tbody>
              {state.quote.networks.map((n) => (
                <tr key={n.operator}>
                  <th scope="row">{n.operator}</th>
                  <td>{money(n.perGbUsd)} per GB</td>
                </tr>
              ))}
            </tbody>
          </table>

          {state.quote.networks.length > 1 &&
            state.quote.networks.at(-1)!.perGbUsd > state.quote.cheapest.perGbUsd && (
              <p className="tip">
                Phones pick the strongest signal, not the cheapest. Choose {state.quote.cheapest.operator} in
                your network settings to pay the lower price.
              </p>
            )}

          <div className="packs" role="group" aria-label="How much to load">
            {state.quote.packs.map((p) => (
              <button
                key={p.paidUsd}
                className={`pack${pack === p.paidUsd ? " is-on" : ""}`}
                aria-pressed={pack === p.paidUsd}
                onClick={() => setPack(p.paidUsd)}
              >
                ${p.paidUsd}
              </button>
            ))}
          </div>
          {(() => {
            const p = state.quote.packs.find((x) => x.paidUsd === pack) ?? state.quote.packs[0];
            if (!p) return null;
            return (
              <p className="pack-line">
                ${p.paidUsd} gets you about {gb(p.bestGb)} GB
                {p.worstGb < p.bestGb ? `, or ${gb(p.worstGb)} GB on the priciest network` : ""}. It never expires.
              </p>
            );
          })()}

          <div className="result-foot">
            <button className="btn btn-ghost" onClick={() => setState({ step: "pick" })}>Check another country</button>
            <p className="fine">
              {state.quote.source === "snapshot"
                ? `Sample rates from ${state.quote.asOf}. Buying opens at launch.`
                : "Rates update hourly. Buying opens at launch."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
