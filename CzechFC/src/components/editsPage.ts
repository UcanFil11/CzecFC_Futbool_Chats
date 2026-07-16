// Editler sayfası (#/editler) — video klipler, haberler gibi 2'li ızgarada.
// Bir karta tıklayınca video pencere içinde pencere (modal) olarak açılır.

import { editsList } from "../store";
import type { EditItem } from "../types";
import { asset } from "../assets";
import { esc, formatDate } from "../utils";
import { renderContact } from "./sections";
import { openVideoModal } from "./videoModal";

/** Tek bir edit kutusu: üstte video önizleme, altta başlık + kısa açıklama. */
function editCard(e: EditItem, opts: { delay?: number } = {}): string {
  const delay = opts.delay ? ` data-delay="${opts.delay}"` : "";
  // #t=0.1 → ilk kareyi kapak olarak gösterir (metadata yüklenince)
  const thumb = e.video
    ? `<video src="${asset(e.video)}#t=0.1" preload="metadata" muted playsinline></video>
       <span class="edit-card__play" aria-hidden="true">▶</span>`
    : `<div class="edit-card__novideo">CFC</div>`;
  return /* html */ `
    <article class="edit-card reveal"${delay} data-video="${esc(e.video)}" data-title="${esc(e.title)}">
      <div class="edit-card__thumb">${thumb}</div>
      <div class="edit-card__body">
        <span class="edit-card__date">${formatDate(e.date)}</span>
        <h3 class="edit-card__title">${esc(e.title)}</h3>
        ${e.desc ? `<p class="edit-card__desc">${esc(e.desc)}</p>` : ""}
      </div>
    </article>`;
}

export function renderEditsPage(): string {
  const items = editsList();
  const body = items.length
    ? `<div class="news-grid">${items
        .map((e, i) => editCard(e, { delay: (i % 2) + 1 }))
        .join("")}</div>`
    : /* html */ `
        <div class="resting reveal">
          <h3>Editler yakında</h3>
          <p>Bu bölüm hazırlanıyor. Takım editleri çok yakında burada olacak.</p>
        </div>`;

  return /* html */ `
    <main class="page edits-page">
      <section class="section">
        <h2 class="section-title"><span class="bar"></span>Editler</h2>
        <p class="section-sub">Czech FC video klipleri</p>
        ${body}
      </section>
    </main>
    ${renderContact()}
  `;
}

/** Kart tıklamalarını video modalına bağlar. */
export function setupEdits(): void {
  const page = document.querySelector<HTMLElement>(".edits-page");
  if (!page) return;
  page.addEventListener("click", (e) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>(".edit-card");
    const video = card?.dataset.video;
    if (video) openVideoModal(asset(video), card!.dataset.title || "");
  });
}
