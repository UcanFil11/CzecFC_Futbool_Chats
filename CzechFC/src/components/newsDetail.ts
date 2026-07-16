import { findNews } from "../store";
import type { NewsItem } from "../types";
import { asset } from "../assets";
import { esc, formatDate } from "../utils";
import { renderContact } from "./sections";

function nl2br(s: string): string {
  return esc(s).replace(/\n/g, "<br>");
}

function renderBlocks(n: NewsItem): string {
  if (!n.blocks.length) return "";
  return n.blocks
    .map((b) =>
      b.type === "text"
        ? `<p class="nd-text">${nl2br(b.text)}</p>`
        : b.type === "video"
          ? `<figure class="nd-video"><video src="${asset(b.src)}" controls preload="metadata" playsinline></video></figure>`
          : b.type === "audio"
            ? `<figure class="nd-audio"><audio src="${asset(b.src)}" controls preload="metadata"></audio></figure>`
            : `<figure class="nd-image"><img src="${asset(b.src)}" alt="" loading="lazy"></figure>`
    )
    .join("");
}

function commentDate(ms: number): string {
  return formatDate(new Date(ms).toISOString().slice(0, 10));
}

function renderComments(n: NewsItem): string {
  const list = [...n.comments].sort((a, b) => b.createdAt - a.createdAt);
  const items = list.length
    ? list
        .map(
          (c) => /* html */ `
            <li class="cmt" data-cid="${c.id}" data-text="${esc(c.text)}">
              <div class="cmt__head">
                <span class="cmt__name">${esc(c.name)}</span>
                <span class="cmt__date">${commentDate(c.createdAt)}</span>
              </div>
              <p class="cmt__text">${nl2br(c.text)}</p>
              ${
                c.mine
                  ? `<div class="cmt__actions">
                       <button type="button" class="cmt-act" data-cact="edit">Düzenle</button>
                       <button type="button" class="cmt-act danger" data-cact="del">Sil</button>
                     </div>`
                  : ""
              }
            </li>`
        )
        .join("")
    : `<li class="cmt cmt--empty">Henüz yorum yok. İlk yorumu sen yap!</li>`;

  return /* html */ `
    <section class="comments" id="yorumlar">
      <h3 class="nd-h3">Yorumlar (${list.length})</h3>
      <form class="cmt-form" data-news="${n.id}">
        <input type="text" class="cmt-name" maxlength="40" placeholder="Adın (zorunlu)" required>
        <textarea class="cmt-text" rows="3" maxlength="2000" placeholder="Yorumun..." required></textarea>
        <button type="submit" class="btn primary">Gönder</button>
      </form>
      <ul class="cmt-list">${items}</ul>
    </section>
  `;
}

export function renderNewsDetail(id: string): string {
  const n = findNews(id);

  if (!n) {
    return /* html */ `
      <main class="news-detail">
        <a class="detail__back" href="#/haberler">‹ Haberlere dön</a>
        <div class="detail__head">
          <h2 class="gold-text">Haber bulunamadı</h2>
          <p class="detail__comp">Aradığınız haber mevcut değil.</p>
        </div>
      </main>
    `;
  }

  const cover = n.cover
    ? `<div class="nd-cover"><img src="${asset(n.cover)}" alt="${esc(n.title)}"></div>`
    : "";

  return /* html */ `
    <main class="news-detail">
      <a class="detail__back" href="#/haberler">‹ Haberlere dön</a>
      ${cover}
      <div class="nd-head">
        <span class="nd-date">${formatDate(n.date)}</span>
        <h1 class="nd-title">${esc(n.title)}</h1>
      </div>
      <div class="nd-body">${renderBlocks(n)}</div>
      ${renderComments(n)}
    </main>
    ${renderContact()}
  `;
}
