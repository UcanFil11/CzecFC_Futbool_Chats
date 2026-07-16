import type { Match } from "../types";
import { esc, formatDate, score, usSide } from "../utils";

/** Belirli takıma ait golleri "oyuncu dk'" satırları olarak döndürür. */
function goalsColumn(m: Match, team: 1 | 2): string {
  const items = m.goals
    .filter((g) => g.team === team)
    .sort((a, b) => a.minute - b.minute)
    .map(
      (g) => /* html */ `
        <li><span class="g-min">${g.minute}'</span> ${esc(g.player)}</li>`
    )
    .join("");
  return `<ul class="card__goals">${items}</ul>`;
}

/**
 * /maclar sayfasındaki büyük "güncel maç" kartı.
 * Üstte skor + takımlar, solda tarih/saat/canlı dakika, altta goller.
 */
export function renderMatchCard(m: Match): string {
  const [s1, s2] = score(m);
  const us = usSide(m);
  const live = m.phase === "live";
  const left = us === 1 ? "us" : "";
  const right = us === 2 ? "us" : "";

  const liveBadge = live
    ? `<span class="card__live"><span class="dot"></span>CANLI · DEVAM EDİYOR</span>`
    : `<span class="card__live card__live--done">MAÇ SONU</span>`;

  return /* html */ `
    <a href="#/match/${m.id}" class="card ${live ? "card--live" : ""} reveal">
      <div class="card__top">
        <div class="card__meta">
          <span class="card__date">${formatDate(m.date)}</span>
          <span class="card__time">${esc(m.time)}</span>
          ${liveBadge}
        </div>
        <div class="card__scoreline">
          <span class="card__team left ${left}">${esc(m.team1)}</span>
          <span class="card__score">${s1} <span class="dash">-</span> ${s2}</span>
          <span class="card__team right ${right}">${esc(m.team2)}</span>
        </div>
      </div>
      <div class="card__goalsrow">
        ${goalsColumn(m, 1)}
        <span class="card__ball">⚽</span>
        ${goalsColumn(m, 2)}
      </div>
      <span class="card__hint">Ayrıntılar için tıkla ›</span>
    </a>
  `;
}
