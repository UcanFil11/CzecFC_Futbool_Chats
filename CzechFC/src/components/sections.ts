import { contact, TEAM_NAME, TEAM_SLOGAN } from "../data";
import { finishedMatches, liveMatch, newsList } from "../store";
import { esc } from "../utils";
import { logoUrl } from "../assets";
import { renderMatchStrip } from "./matchStrip";
import { renderNewsCard } from "./newsCard";

/** Ana sayfa: güncel (devam eden) maç şeridi. Maç yoksa "dinleniyoruz". */
export function renderCurrentMatch(): string {
  const m = liveMatch();
  const body = m
    ? renderMatchStrip(m)
    : /* html */ `
        <div class="resting reveal">
          <h3>Şimdilik dinleniyoruz</h3>
          <p>Şu an oynanan bir maç yok — bir sonraki maçımız için bizi takipte kalın.</p>
        </div>`;

  return /* html */ `
    <section class="section" id="guncel">
      <h2 class="section-title"><span class="bar"></span>Güncel Maç</h2>
      <p class="section-sub">Devam eden karşılaşma</p>
      ${body}
    </section>
  `;
}

/** Ana sayfa: son maçlar (en yeniden eskiye, en fazla 5). */
export function renderRecentMatches(): string {
  const finished = finishedMatches().slice(0, 5);
  const body = finished.length
    ? finished.map((m, i) => renderMatchStrip(m, { delay: (i % 5) + 1 })).join("")
    : `<div class="resting reveal"><p>Henüz tamamlanmış maç yok.</p></div>`;

  return /* html */ `
    <section class="section" id="son-maclar">
      <h2 class="section-title"><span class="bar"></span>Son Maçlar</h2>
      <p class="section-sub">Skorlar ve sonuçlar</p>
      ${body}
      <div class="section-more">
        <a class="btn-ghost" href="#/maclar">Tüm maçlar →</a>
      </div>
    </section>
  `;
}

/** Ana sayfa: en son 2 haber (maçların altında). Haber yoksa gizli. */
export function renderLatestNews(): string {
  const items = newsList().slice(0, 2);
  if (!items.length) return "";
  const cards = items
    .map((n, i) => renderNewsCard(n, { delay: (i % 2) + 1 }))
    .join("");
  return /* html */ `
    <section class="section" id="haberler-ozet">
      <h2 class="section-title"><span class="bar"></span>Haberler</h2>
      <p class="section-sub">Son gelişmeler</p>
      <div class="news-grid">${cards}</div>
      <div class="section-more">
        <a class="btn-ghost" href="#/haberler">Tüm haberler →</a>
      </div>
    </section>
  `;
}

/** İletişim / footer bölümü (her sayfanın altında). */
export function renderContact(): string {
  const social = contact.social
    .map((s) => `<li><a href="${s.href}">${esc(s.label)}</a></li>`)
    .join("");

  return /* html */ `
    <footer class="footer" id="iletisim">
      <div class="footer__inner reveal">
        <div>
          <div class="footer__brand">
            <img src="${logoUrl}" alt="${TEAM_NAME} logo" />
            <div>
              <div class="name">${TEAM_NAME}</div>
              <div class="slogan">${TEAM_SLOGAN}</div>
            </div>
          </div>
        </div>
        <div>
          <h4>İletişim</h4>
          <ul>
            <li>${esc(contact.address)}</li>
            <li><a href="mailto:${esc(contact.email)}">${esc(contact.email)}</a></li>
            <li><a href="tel:${esc(contact.phone)}">${esc(contact.phone)}</a></li>
          </ul>
        </div>
        <div>
          <h4>Sosyal Medya</h4>
          <ul>${social}</ul>
        </div>
      </div>
      <div class="footer__bottom">
        © ${new Date().getFullYear()} ${TEAM_NAME}. Tüm hakları saklıdır.
      </div>
    </footer>
  `;
}
