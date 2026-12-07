"use client";

import { useMemo, useState } from "react";
import { COUNTRY_CODES, countryName } from "../../lib/countries.ts";
import { CountryPicker } from "./CountryPicker.tsx";
import { fill, type Dict, type Lang } from "../../lib/i18n.ts";
import { dataText, priceBand } from "../../lib/pricing.ts";
import type { PublicQuote } from "../../lib/quote.ts";

type State =
  | { step: "ask" }
  | { step: "pick" }
  | { step: "loading" }
  | { step: "shown"; quote: PublicQuote }
  | { step: "problem"; message: string };

const money = (n: number) => `$${n.toFixed(2)}`;
const gb = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));

export function RatesChecker({ guess, lang, t }: { guess: string | null; lang: Lang; t: Dict }) {
  const [country, setCountry] = useState<string>(guess ?? "");
  const [state, setState] = useState<State>({ step: guess ? "ask" : "pick" });
  const [pack, setPack] = useState(10);

  const options = useMemo(
    () => COUNTRY_CODES.map((c) => ({ code: c, name: countryName(c, lang) })).sort((x, y) => x.name.localeCompare(y.name, lang)),
    [lang],
  );
  const name = country ? countryName(country, lang) : "";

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
        404: fill(t.noCover, { name: countryName(code, lang) }),
        503: t.notLive,
      };
      setState({ step: "problem", message: messages[res.status] ?? t.failed });
    } catch {
      setState({ step: "problem", message: t.failed });
    }
  }

  const picker = (
    <div className="picker">
      <p className="picker-label">{t.where}</p>
      <CountryPicker field searchLabel={t.search} countries={options} value={country} onChange={(code) => void load(code)} />
    </div>
  );

  return (
    <div className="checker" aria-live="polite">
      {state.step === "ask" && (
        <div className="ask">
          <p className="ask-line" suppressHydrationWarning>{fill(t.looks, { name })}</p>
          <div className="ask-actions">
            <button className="btn btn-primary" onClick={() => void load(country)}>{t.yes}</button>
            <button className="btn btn-ghost" onClick={() => setState({ step: "pick" })}>{t.change}</button>
          </div>
        </div>
      )}

      {state.step === "pick" && picker}

      {state.step === "loading" && <p className="ask-line">{fill(t.getting, { name })}</p>}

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
              <span> {t.perGb}</span>
            </p>
            <p className="result-where">
              {fill(t.inOn, { name, op: state.quote.cheapest.operator })}
            </p>
            {priceBand(state.quote.cheapest.perGbUsd) !== "ok" && (
              <p className="result-warn" role="status">{fill(t.pricey, { usd: "$10", amt: dataText(10 / state.quote.cheapest.perGbUsd) })}</p>
            )}
          </div>

          <table className="networks">
            <caption>{t.byNetwork}</caption>
            <tbody>
              {state.quote.networks.map((n) => (
                <tr key={n.operator}>
                  <th scope="row">{n.operator}</th>
                  <td>{money(n.perGbUsd)} {t.perGb}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {state.quote.networks.length > 1 &&
            state.quote.networks.at(-1)!.perGbUsd > state.quote.cheapest.perGbUsd && (
              <p className="tip">
                {fill(t.tip, { op: state.quote.cheapest.operator })}
              </p>
            )}

          <div className="packs" role="group" aria-label={t.howMuch}>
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
                {fill(t.gets, { usd: `$${p.paidUsd}`, gb: gb(p.bestGb) })}
                {p.worstGb < p.bestGb ? fill(t.orWorst, { gb: gb(p.worstGb) }) : ""}{lang === "ja" || lang === "zh" ? "。" : ". "}{t.neverExpires}
              </p>
            );
          })()}

          <div className="result-foot">
            <button className="btn btn-ghost" onClick={() => setState({ step: "pick" })}>{t.another}</button>
            <a className="btn btn-primary" href="/app">{t.cta}</a>
            <p className="fine">
              {state.quote.source === "snapshot" ? fill(t.sample, { date: state.quote.asOf ?? "" }) : t.hourly}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
