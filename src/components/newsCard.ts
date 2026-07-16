import type { NewsItem } from "../types";
import { asset } from "../assets";
import { esc, formatDate } from "../utils";

/** /haberler ve ana sayfadaki kare haber kutusu (kapak + başlık). */
export function renderNewsCard(n: NewsItem, opts: { delay?: number } = {}): string {
  const delay = opts.delay ? ` data-delay="${opts.delay}"` : "";
  const cover = n.cover
    ? `<img src="${asset(n.cover)}" alt="${esc(n.title)}" loading="lazy">`
    : `<div class="news-card__nocover">CFC</div>`;
  return /* html */ `
    <a href="#/haber/${n.id}" class="news-card reveal"${delay}>
      <div class="news-card__cover">${cover}</div>
      <div class="news-card__body">
        <span class="news-card__date">${formatDate(n.date)}</span>
        <h3 class="news-card__title">${esc(n.title)}</h3>
      </div>
    </a>
  `;
}
