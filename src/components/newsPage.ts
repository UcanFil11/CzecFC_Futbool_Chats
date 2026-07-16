import { newsList } from "../store";
import { renderNewsCard } from "./newsCard";
import { renderContact } from "./sections";

/** /haberler sayfası — kapak+başlık kutuları (2'li grid). */
export function renderNewsPage(): string {
  const items = newsList();

  const body = items.length
    ? `<div class="news-grid">${items
        .map((n, i) => renderNewsCard(n, { delay: (i % 2) + 1 }))
        .join("")}</div>`
    : /* html */ `
        <div class="resting reveal">
          <h3>Haberler yakında</h3>
          <p>Bu bölüm hazırlanıyor. Takım haberleri çok yakında burada olacak.</p>
        </div>`;

  return /* html */ `
    <main class="page">
      <section class="section">
        <h2 class="section-title"><span class="bar"></span>Haberler</h2>
        <p class="section-sub">Czech FC'den son gelişmeler</p>
        ${body}
      </section>
    </main>
    ${renderContact()}
  `;
}
