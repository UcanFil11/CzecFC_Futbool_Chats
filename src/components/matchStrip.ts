import type { Match } from "../types";
import { esc, formatDate, resultClass, resultLabel, score, usSide } from "../utils";

/**
 * Tek bir maç şeridi (dar/uzun).
 * Sol: tarih + başlama saati. Orta: takımlar + skor.
 * Sağ: canlı ise "Canlı + dakika", bitmiş ise G/B/M.
 * Tıklanınca maç detayına götürür.
 */
export function renderMatchStrip(m: Match, opts: { delay?: number } = {}): string {
  const live = m.phase === "live";
  const [s1, s2] = score(m);
  const us = usSide(m);
  const rc = resultClass(m);
  const delay = opts.delay ? ` data-delay="${opts.delay}"` : "";

  const left = us === 1 ? "us" : "";
  const right = us === 2 ? "us" : "";

  const dateTime = /* html */ `
    <span class="strip__when">
      <span class="strip__date">${formatDate(m.date)}</span>
      <span class="strip__time">${esc(m.time)}</span>
    </span>`;

  const rightSide = live
    ? `<span class="live-pill"><span class="dot"></span>CANLI</span>`
    : rc
    ? `<span class="strip__badge ${rc}">${resultLabel(m)}</span>`
    : `<span class="strip__badge" style="visibility:hidden"></span>`;

  return /* html */ `
    <a href="#/match/${m.id}"
       class="strip ${live ? "strip--live" : ""} reveal"${delay}>
      ${dateTime}
      <span class="strip__teams">
        <span class="strip__team left ${left}">${esc(m.team1)}</span>
        <span class="strip__score">${s1} <span class="vs">-</span> ${s2}</span>
        <span class="strip__team right ${right}">${esc(m.team2)}</span>
      </span>
      ${rightSide}
      <span class="strip__chev" aria-hidden="true">›</span>
    </a>
  `;
}
