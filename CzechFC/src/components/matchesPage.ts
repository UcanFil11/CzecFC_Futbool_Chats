import { finishedMatches, liveMatch } from "../store";
import { renderMatchCard } from "./matchCard";
import { renderMatchStrip } from "./matchStrip";
import { renderContact } from "./sections";

/** /maclar sayfası: üstte güncel maç kartı, altta tüm geçmiş maçlar. */
export function renderMatchesPage(): string {
  const live = liveMatch();
  const finished = finishedMatches();

  const current = live
    ? renderMatchCard(live)
    : /* html */ `
        <div class="resting reveal">
          <h3>Şu an beklemedeyiz</h3>
          <p>Şu an oynanan bir maç yok. Maç başladığında burada canlı göreceksiniz.</p>
        </div>`;

  const past = finished.length
    ? finished.map((m, i) => renderMatchStrip(m, { delay: (i % 5) + 1 })).join("")
    : `<div class="resting reveal"><p>Henüz tamamlanmış maç yok.</p></div>`;

  return /* html */ `
    <main class="page">
      <section class="section">
        <h2 class="section-title"><span class="bar"></span>Güncel Maç</h2>
        <p class="section-sub">Devam eden karşılaşma</p>
        ${current}
      </section>

      <section class="section">
        <h2 class="section-title"><span class="bar"></span>Tüm Maçlar</h2>
        <p class="section-sub">En yeniden eskiye</p>
        ${past}
      </section>
    </main>
    ${renderContact()}
  `;
}
