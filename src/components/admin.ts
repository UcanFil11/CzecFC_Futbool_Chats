// Czech FC — Admin Paneli
// Gizli hash yolu (config.ADMIN_HASH) ile erişilir. Hesap sistemi yoktur.
// Tüm değişiklikler store üzerinden sunucu API'sine gider.

import "cropperjs/dist/cropper.css";
import Cropper from "cropperjs";
import Sortable from "sortablejs";
import {
  addEdit,
  addGoal,
  addMatch,
  addMoment,
  addNews,
  closeVoiceRoom,
  deleteMatch,
  editsList,
  findEdit,
  findMatch,
  findNews,
  finishedMatches,
  finishMatch,
  getChat,
  getSettings,
  listVoiceRooms,
  liveMatches,
  loadChat,
  newsList,
  removeChatMessage,
  removeComment,
  removeEdit,
  removeGoal,
  removeMoment,
  removeNews,
  setChatPolling,
  setSettings,
  setStats,
  subscribeChat,
  updateEdit,
  updateNews,
  uploadAudio,
  uploadImage,
  uploadVideo,
} from "../store";
import type {
  ChatMessage,
  Match,
  MatchStats,
  MomentType,
  NewsBlock,
  TeamSide,
  VoiceRoomSummary,
} from "../types";
import { asset } from "../assets";
import { canvasToDataURL, fileToDataURL, resizeDataURL } from "../image";
import { mountProgress } from "./progress";
import { esc, formatDate, score, STAT_DEFS, todayISO, uid } from "../utils";

type Category = "maclar" | "haberler" | "editler" | "sohbet" | "sesli";
let currentCat: Category = "maclar";

// Sohbet sekmesi açıkken canlı güncelleme aboneliği
let adminChatUnsub: (() => void) | null = null;

// Sesli sohbet sekmesi açıkken oda listesini yenileyen zamanlayıcı
let adminVoiceTimer: number | null = null;

// Edit editörü durumu (modal açıkken)
let editItemId: string | null = null;
let editItemVideo = "";

// Haber editörü durumu (modal açıkken)
let editNewsId: string | null = null;
let editCover = "";
let cropper: Cropper | null = null;

export function renderAdminShell(): string {
  return /* html */ `
    <div class="admin" id="adminRoot">
      <aside class="admin__side">
        <div class="admin__brand">CFC · Kontrol</div>
        <button class="admin__cat" data-action="cat" data-cat="maclar">⚽ Maçlar</button>
        <button class="admin__cat" data-action="cat" data-cat="haberler">📰 Haberler</button>
        <button class="admin__cat" data-action="cat" data-cat="editler">🎬 Editler</button>
        <button class="admin__cat" data-action="cat" data-cat="sohbet">💬 Sohbet</button>
        <button class="admin__cat" data-action="cat" data-cat="sesli">🔊 Sesli Sohbetler</button>
        <a class="admin__exit" href="#/">← Siteye dön</a>
      </aside>
      <main class="admin__main" id="adminMain"></main>
      <div class="modal-overlay" id="modalRoot" hidden></div>
      <div class="crop-overlay" id="cropRoot" hidden></div>
    </div>
  `;
}

function el<T extends HTMLElement = HTMLElement>(sel: string): T | null {
  return document.querySelector<T>(sel);
}

function val(sel: string): string {
  const node = el<HTMLInputElement | HTMLSelectElement>(sel);
  return node ? node.value.trim() : "";
}

function teamOptions(m: Match, selected?: TeamSide): string {
  const opt = (v: TeamSide, label: string) =>
    `<option value="${v}"${selected === v ? " selected" : ""}>${esc(label)}</option>`;
  return opt(1, m.team1) + opt(2, m.team2);
}

function adminMatchRow(m: Match, ongoing: boolean): string {
  const [s1, s2] = score(m);
  return /* html */ `
    <div class="arow">
      <div class="arow__info">
        <span class="arow__teams">${esc(m.team1)} <b>${s1} - ${s2}</b> ${esc(m.team2)}</span>
        <span class="arow__meta">${formatDate(m.date)} · ${esc(m.time)}</span>
      </div>
      <div class="arow__btns">
        <button class="btn-sm" data-action="open-update" data-id="${m.id}">Güncelle</button>
        ${
          ongoing
            ? `<button class="btn-sm danger" data-action="finish-match" data-id="${m.id}">Maçı Bitir</button>`
            : `<button class="btn-sm ghost" data-action="delete-match" data-id="${m.id}">Sil</button>`
        }
      </div>
    </div>`;
}

// ---- Sohbet (admin) ----

function adminMsgRow(m: ChatMessage): string {
  const t = new Date(m.createdAt);
  const hhmm = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  const img = m.image ? `<img class="achat__img" src="${asset(m.image)}" alt="">` : "";
  const txt = m.text ? `<p class="achat__text">${esc(m.text)}</p>` : "";
  return /* html */ `
    <div class="achat">
      <div class="achat__main">
        <div class="achat__head">
          <span class="achat__name">${esc(m.name)}</span>
          <span class="achat__time">${formatDate(t.toISOString().slice(0, 10))} · ${hhmm}</span>
        </div>
        ${txt}${img}
      </div>
      <button class="btn-sm danger" data-action="admin-del-chat" data-id="${m.id}">Sil</button>
    </div>`;
}

function renderAdminChatList(): void {
  const box = el("#admChat");
  if (!box) return;
  const msgs = [...getChat().messages].reverse(); // en yeni üstte
  box.innerHTML = msgs.length
    ? msgs.map(adminMsgRow).join("")
    : `<p class="admin__empty">Henüz mesaj yok.</p>`;
}

function startAdminChat(): void {
  stopAdminChat();
  loadChat()
    .then(renderAdminChatList)
    .catch(() => {
      const box = el("#admChat");
      if (box) box.innerHTML = `<p class="admin__empty">Sohbet yüklenemedi.</p>`;
    });
  adminChatUnsub = subscribeChat(renderAdminChatList);
  setChatPolling(true);
}

function stopAdminChat(): void {
  setChatPolling(false);
  adminChatUnsub?.();
  adminChatUnsub = null;
}

// ---- Ayar anahtarı (aç/kapat) ----

function toggleSwitch(action: string, label: string, on: boolean, hint: string): string {
  return /* html */ `
    <div class="admin-toggle">
      <div class="admin-toggle__text">
        <span class="admin-toggle__label">${esc(label)}</span>
        <span class="admin-toggle__hint">${esc(hint)}</span>
      </div>
      <button type="button" class="switch ${on ? "on" : "off"}" data-action="${action}" role="switch" aria-checked="${on}">
        <span class="switch__dot"></span>
        <span class="switch__state">${on ? "Açık" : "Kapalı"}</span>
      </button>
    </div>`;
}

// ---- Sesli sohbetler (admin) ----

function adminVoiceRow(r: VoiceRoomSummary): string {
  const people = r.participants.length ? r.participants.map(esc).join(", ") : "boş";
  return /* html */ `
    <div class="arow">
      <div class="arow__info">
        <span class="arow__teams">${r.hasPassword ? "🔒 " : ""}${esc(r.name)} <b>· ${r.count} kişi</b>${
          r.sharingCount ? ` · 🖥️ ${r.sharingCount}` : ""
        }</span>
        <span class="arow__meta">${people}</span>
      </div>
      <div class="arow__btns">
        <button class="btn-sm danger" data-action="close-voice-room" data-id="${r.id}">Kapat</button>
      </div>
    </div>`;
}

async function renderAdminVoiceList(): Promise<void> {
  const box = el("#admVoice");
  if (!box) return;
  try {
    const { rooms } = await listVoiceRooms();
    box.innerHTML = rooms.length
      ? rooms.map(adminVoiceRow).join("")
      : `<p class="admin__empty">Şu anda açık sesli oda yok.</p>`;
  } catch {
    box.innerHTML = `<p class="admin__empty">Sesli odalar yüklenemedi.</p>`;
  }
}

function startAdminVoice(): void {
  stopAdminVoice();
  renderAdminVoiceList();
  adminVoiceTimer = window.setInterval(renderAdminVoiceList, 3000);
}

function stopAdminVoice(): void {
  if (adminVoiceTimer !== null) {
    clearInterval(adminVoiceTimer);
    adminVoiceTimer = null;
  }
}

function renderMain(): void {
  const main = el("#adminMain");
  if (!main) return;

  // Başka bir sekmeye geçildiyse canlı abonelik/yoklamaları kapat
  if (currentCat !== "sohbet") stopAdminChat();
  if (currentCat !== "sesli") stopAdminVoice();

  document.querySelectorAll<HTMLElement>(".admin__cat").forEach((b) => {
    b.classList.toggle("active", b.dataset.cat === currentCat);
  });

  if (currentCat === "sohbet") {
    const s = getSettings();
    main.innerHTML = /* html */ `
      <h1 class="admin__h1">Sohbet</h1>
      ${toggleSwitch(
        "toggle-chat",
        "Yazılı sohbet",
        s.chatEnabled,
        "Kapatınca kimse mesaj yazamaz/gönderemez."
      )}
      <p class="admin__hint">Mesajlar canlı güncellenir — uygunsuz mesajları silebilirsin.</p>
      <div class="admin-chat" id="admChat"><p class="admin__empty">Yükleniyor…</p></div>`;
    startAdminChat();
    return;
  }

  if (currentCat === "sesli") {
    const s = getSettings();
    main.innerHTML = /* html */ `
      <h1 class="admin__h1">Sesli Sohbetler</h1>
      ${toggleSwitch(
        "toggle-voice",
        "Sesli sohbet",
        s.voiceEnabled,
        "Kapatınca yeni oda kurulamaz ve açık tüm odalar anında kapanır."
      )}
      <p class="admin__hint">Açık odalar ve katılımcıları — istediğin odayı kapatabilirsin.</p>
      <div class="anews" id="admVoice"><p class="admin__empty">Yükleniyor…</p></div>`;
    startAdminVoice();
    return;
  }

  if (currentCat === "maclar") {
    const live = liveMatches();
    const finished = finishedMatches();
    main.innerHTML = /* html */ `
      <h1 class="admin__h1">Maçlar</h1>
      <button class="btn-sm" data-action="open-add-match">＋ Maç Ekle</button>
      <h2 class="admin__h2">Devam Eden Maçlar</h2>
      ${
        live.length
          ? live.map((m) => adminMatchRow(m, true)).join("")
          : `<p class="admin__empty">Devam eden maç yok.</p>`
      }
      <h2 class="admin__h2">Geçmiş Maçlar</h2>
      ${
        finished.length
          ? finished.map((m) => adminMatchRow(m, false)).join("")
          : `<p class="admin__empty">Henüz tamamlanmış maç yok.</p>`
      }`;
    return;
  }

  if (currentCat === "editler") {
    const edits = editsList();
    main.innerHTML = /* html */ `
      <h1 class="admin__h1">Editler</h1>
      <button class="btn-sm" data-action="open-add-edit">＋ Edit Ekle</button>
      <div class="anews">
        ${
          edits.length
            ? edits
                .map(
                  (e) => /* html */ `
                    <div class="arow">
                      <div class="arow__info">
                        <span class="arow__teams">${esc(e.title)}</span>
                        <span class="arow__meta">${formatDate(e.date)}</span>
                      </div>
                      <div class="arow__btns">
                        <button class="btn-sm" data-action="open-edit-edit" data-id="${e.id}">Güncelle</button>
                        <button class="btn-sm ghost" data-action="delete-edit" data-id="${e.id}">Sil</button>
                      </div>
                    </div>`
                )
                .join("")
            : `<p class="admin__empty">Henüz edit yok.</p>`
        }
      </div>`;
    return;
  }

  const news = newsList();
  main.innerHTML = /* html */ `
    <h1 class="admin__h1">Haberler</h1>
    <button class="btn-sm" data-action="open-add-news">＋ Haber Ekle</button>
    <div class="anews">
      ${
        news.length
          ? news
              .map(
                (n) => /* html */ `
                  <div class="arow">
                    <div class="arow__info">
                      <span class="arow__teams">${esc(n.title)}</span>
                      <span class="arow__meta">${formatDate(n.date)}</span>
                    </div>
                    <div class="arow__btns">
                      <button class="btn-sm" data-action="open-edit-news" data-id="${n.id}">Güncelle</button>
                      <button class="btn-sm" data-action="open-comments" data-id="${n.id}">Yorumlar (${n.comments.length})</button>
                      <button class="btn-sm ghost" data-action="delete-news" data-id="${n.id}">Sil</button>
                    </div>
                  </div>`
              )
              .join("")
          : `<p class="admin__empty">Henüz haber yok.</p>`
      }
    </div>`;
}

function openModal(html: string): void {
  const root = el("#modalRoot");
  if (!root) return;
  root.innerHTML = `<div class="modal">${html}</div>`;
  root.hidden = false;
}

function closeModal(): void {
  const root = el("#modalRoot");
  if (!root) return;
  root.hidden = true;
  root.innerHTML = "";
}

function modalHead(title: string): string {
  return /* html */ `
    <div class="modal__head">
      <h2>${esc(title)}</h2>
      <button class="modal__x" data-action="close-modal" aria-label="Kapat">×</button>
    </div>`;
}

function openAddMatchModal(): void {
  openModal(/* html */ `
    ${modalHead("Maç Ekle")}
    <div class="modal__body">
      <label class="fld"><span>Maç Tarihi</span>
        <input type="date" id="f-date" value="${todayISO()}"></label>
      <label class="fld"><span>Başlangıç Saati</span>
        <input type="time" id="f-time" value="20:00"></label>
      <label class="fld"><span>1. Takım (sol)</span>
        <input type="text" id="f-team1" placeholder="Örn. Czech FC"></label>
      <label class="fld"><span>2. Takım (sağ)</span>
        <input type="text" id="f-team2" placeholder="Örn. Rakip Takım"></label>
    </div>
    <div class="modal__foot">
      <button class="btn" data-action="close-modal">İptal</button>
      <button class="btn primary" data-action="submit-add-match">Ekle</button>
    </div>`);
}

// ---- Haber editörü ----

function coverAreaHTML(): string {
  const prev = editCover
    ? `<img src="${asset(editCover)}" alt="kapak">`
    : `<span class="cover-empty">Kapak yok — seçince 16:9 kırpma açılır</span>`;
  return /* html */ `
    <div class="cover-prev">${prev}</div>
    <div class="cover-btns">
      <button type="button" class="btn" data-action="pick-cover">${editCover ? "Kapağı Değiştir" : "Kapak Seç"}</button>
      ${editCover ? `<button type="button" class="btn-sm ghost" data-action="remove-cover">Resmi Kaldır</button>` : ""}
    </div>
    <input type="file" accept="image/*" id="coverInput" data-action="cover-input" hidden>`;
}

function textBlockHTML(id: string, text = ""): string {
  return /* html */ `
    <div class="nb-block" data-type="text" data-id="${id}">
      <span class="nb-handle" title="Sürükle">⠿</span>
      <div class="nb-content">
        <textarea class="nb-textarea" rows="3" placeholder="Metin yaz...">${esc(text)}</textarea>
      </div>
      <button type="button" class="nb-del" data-action="nb-del" title="Sil">×</button>
    </div>`;
}

function imageBlockHTML(id: string, src = ""): string {
  const prev = src
    ? `<img src="${asset(src)}" alt="">`
    : `<span class="nb-img-empty">Resim seçilmedi</span>`;
  return /* html */ `
    <div class="nb-block" data-type="image" data-id="${id}" data-src="${src}">
      <span class="nb-handle" title="Sürükle">⠿</span>
      <div class="nb-content nb-image">
        <div class="nb-img-prev">${prev}</div>
        <input type="file" accept="image/*" class="nb-img-input" data-action="nb-img-input">
      </div>
      <button type="button" class="nb-del" data-action="nb-del" title="Sil">×</button>
    </div>`;
}

function videoBlockHTML(id: string, src = ""): string {
  const prev = src
    ? `<video src="${asset(src)}" controls preload="metadata"></video>`
    : `<span class="nb-img-empty">Video seçilmedi</span>`;
  return /* html */ `
    <div class="nb-block" data-type="video" data-id="${id}" data-src="${src}">
      <span class="nb-handle" title="Sürükle">⠿</span>
      <div class="nb-content nb-image">
        <div class="nb-img-prev nb-vid-prev">${prev}</div>
        <input type="file" accept="video/*" class="nb-img-input" data-action="nb-vid-input">
      </div>
      <button type="button" class="nb-del" data-action="nb-del" title="Sil">×</button>
    </div>`;
}

function audioBlockHTML(id: string, src = ""): string {
  const prev = src
    ? `<audio src="${asset(src)}" controls preload="metadata"></audio>`
    : `<span class="nb-img-empty">Ses seçilmedi</span>`;
  return /* html */ `
    <div class="nb-block" data-type="audio" data-id="${id}" data-src="${src}">
      <span class="nb-handle" title="Sürükle">⠿</span>
      <div class="nb-content nb-image">
        <div class="nb-img-prev nb-aud-prev">${prev}</div>
        <input type="file" accept="audio/*" class="nb-img-input" data-action="nb-aud-input">
      </div>
      <button type="button" class="nb-del" data-action="nb-del" title="Sil">×</button>
    </div>`;
}

function openNewsModal(id?: string): void {
  editNewsId = id ?? null;
  const existing = id ? findNews(id) : undefined;
  editCover = existing?.cover ?? "";
  const title = existing?.title ?? "";
  const date = existing?.date ?? todayISO();
  const blocksHTML = (existing?.blocks ?? [])
    .map((b) =>
      b.type === "text"
        ? textBlockHTML(b.id, b.text)
        : b.type === "video"
          ? videoBlockHTML(b.id, b.src)
          : b.type === "audio"
            ? audioBlockHTML(b.id, b.src)
            : imageBlockHTML(b.id, b.src)
    )
    .join("");

  openModal(/* html */ `
    ${modalHead(id ? "Haberi Güncelle" : "Haber Ekle")}
    <div class="modal__body">
      <label class="fld"><span>Tarih</span>
        <input type="date" id="news-date" value="${date}"></label>
      <label class="fld"><span>Başlık</span>
        <input type="text" id="news-title" placeholder="Haber başlığı" value="${esc(title)}"></label>

      <div class="fld">
        <span>Ana Resim (kapak · 16:9)</span>
        <div class="cover-edit" id="coverArea">${coverAreaHTML()}</div>
      </div>

      <div class="fld">
        <span>İçerik</span>
        <div class="nb-toolbar">
          <button type="button" class="btn-sm" data-action="nb-add-image">🖼 Ara Resim Ekle</button>
          <button type="button" class="btn-sm" data-action="nb-add-video">🎬 Video Ekle</button>
          <button type="button" class="btn-sm" data-action="nb-add-audio">🎵 Ses Ekle</button>
          <button type="button" class="btn-sm" data-action="nb-add-text">📝 Metin Ekle</button>
        </div>
        <div class="nb-list" id="nbList">${blocksHTML}</div>
        <p class="nb-hint">Blokları ⠿ tutamacından sürükleyerek sıralayabilirsin.</p>
      </div>
    </div>
    <div class="modal__foot">
      <button class="btn" data-action="close-modal">İptal</button>
      <button class="btn primary" data-action="submit-news">${id ? "Güncelle" : "Yayınla"}</button>
    </div>`);

  initSortable();
}

function initSortable(): void {
  const list = el("#nbList");
  if (list) Sortable.create(list, { handle: ".nb-handle", animation: 150 });
}

function appendBlock(html: string): void {
  el("#nbList")?.insertAdjacentHTML("beforeend", html);
}

function readBlocks(): NewsBlock[] {
  const out: NewsBlock[] = [];
  document.querySelectorAll<HTMLElement>("#nbList .nb-block").forEach((b) => {
    const bid = b.dataset.id || uid();
    if (b.dataset.type === "text") {
      const text = b.querySelector<HTMLTextAreaElement>("textarea")!.value.trim();
      if (text) out.push({ id: bid, type: "text", text });
    } else {
      const src = b.dataset.src || "";
      const t = b.dataset.type;
      const type = t === "video" ? "video" : t === "audio" ? "audio" : "image";
      if (src) out.push({ id: bid, type, src });
    }
  });
  return out;
}

function updateCoverArea(): void {
  const a = el("#coverArea");
  if (a) a.innerHTML = coverAreaHTML();
}

// ---- Edit (video klip) editörü ----

function editVideoAreaHTML(): string {
  const prev = editItemVideo
    ? `<video src="${asset(editItemVideo)}" controls preload="metadata"></video>`
    : `<span class="nb-img-empty">Video seçilmedi</span>`;
  return /* html */ `
    <div class="cover-prev nb-vid-prev">${prev}</div>
    <div class="cover-btns">
      <button type="button" class="btn" data-action="pick-edit-video">${editItemVideo ? "Videoyu Değiştir" : "Video Seç"}</button>
      ${editItemVideo ? `<button type="button" class="btn-sm ghost" data-action="remove-edit-video">Videoyu Kaldır</button>` : ""}
    </div>
    <input type="file" accept="video/*" id="editVideoInput" data-action="edit-vid-input" hidden>`;
}

function updateEditVideoArea(): void {
  const a = el("#editVideoArea");
  if (a) a.innerHTML = editVideoAreaHTML();
}

function openEditEditorModal(id?: string): void {
  editItemId = id ?? null;
  const existing = id ? findEdit(id) : undefined;
  editItemVideo = existing?.video ?? "";
  const title = existing?.title ?? "";
  const desc = existing?.desc ?? "";
  const date = existing?.date ?? todayISO();

  openModal(/* html */ `
    ${modalHead(id ? "Edit'i Güncelle" : "Edit Ekle")}
    <div class="modal__body">
      <label class="fld"><span>Tarih</span>
        <input type="date" id="edit-date" value="${date}"></label>
      <label class="fld"><span>Başlık</span>
        <input type="text" id="edit-title" placeholder="Edit başlığı" value="${esc(title)}"></label>

      <div class="fld">
        <span>Video</span>
        <div class="edit-video" id="editVideoArea">${editVideoAreaHTML()}</div>
      </div>

      <label class="fld"><span>Açıklama (kısa)</span>
        <textarea id="edit-desc" rows="2" placeholder="Kısa açıklama...">${esc(desc)}</textarea></label>
    </div>
    <div class="modal__foot">
      <button class="btn" data-action="close-modal">İptal</button>
      <button class="btn primary" data-action="submit-edit">${id ? "Güncelle" : "Yayınla"}</button>
    </div>`);
}

function openCommentsModal(id: string): void {
  const n = findNews(id);
  if (!n) return;
  const list = [...n.comments].sort((a, b) => b.createdAt - a.createdAt);
  const items = list.length
    ? list
        .map(
          (c) => /* html */ `
            <li class="acmt">
              <div class="acmt__head">
                <span class="acmt__name">${esc(c.name)}</span>
                <span class="acmt__date">${formatDate(
                  new Date(c.createdAt).toISOString().slice(0, 10)
                )}</span>
                <button class="btn-sm danger" data-action="admin-del-comment"
                  data-id="${id}" data-cid="${c.id}">Sil</button>
              </div>
              <p class="acmt__text">${esc(c.text)}</p>
            </li>`
        )
        .join("")
    : `<li class="muted">Henüz yorum yok.</li>`;

  openModal(/* html */ `
    ${modalHead(`Yorumlar — ${esc(n.title)}`)}
    <div class="modal__body">
      <ul class="acmt-list">${items}</ul>
    </div>
    <div class="modal__foot">
      <button class="btn" data-action="close-modal">Kapat</button>
    </div>`);
}

// ---- Kapak kırpma (16:9) ----

function openCropper(dataUrl: string): void {
  const root = el("#cropRoot");
  if (!root) return;
  root.innerHTML = /* html */ `
    <div class="crop-box">
      <div class="crop-head"><h2>Kapağı Kırp (16:9)</h2></div>
      <div class="crop-area"><img id="cropImg" src="${dataUrl}"></div>
      <div class="crop-foot">
        <button type="button" class="btn" data-action="crop-cancel">İptal</button>
        <button type="button" class="btn primary" data-action="crop-apply">Kırp ve Kullan</button>
      </div>
    </div>`;
  root.hidden = false;
  const img = el<HTMLImageElement>("#cropImg")!;
  cropper = new Cropper(img, {
    aspectRatio: 16 / 9,
    viewMode: 1,
    autoCropArea: 1,
    background: false,
  });
}

function closeCropper(): void {
  cropper?.destroy();
  cropper = null;
  const root = el("#cropRoot");
  if (root) {
    root.hidden = true;
    root.innerHTML = "";
  }
}

function readStats(): MatchStats {
  const stats = {} as Record<string, [number, number]>;
  for (const d of STAT_DEFS) {
    const a = Number(val(`#st-${d.key}-0`)) || 0;
    const b = Number(val(`#st-${d.key}-1`)) || 0;
    stats[d.key] = [a, b];
  }
  return stats as MatchStats;
}

function statEditRows(m: Match): string {
  return STAT_DEFS.map(
    (d) => /* html */ `
      <div class="stat-edit__row">
        <input type="number" id="st-${d.key}-0" value="${m.stats[d.key][0]}">
        <span class="stat-edit__label">${esc(d.label)}${d.percent ? " (%)" : ""}</span>
        <input type="number" id="st-${d.key}-1" value="${m.stats[d.key][1]}">
      </div>`
  ).join("");
}

const MOMENT_TYPES: { v: MomentType; label: string }[] = [
  { v: "yellow", label: "🟨 Sarı Kart" },
  { v: "red", label: "🟥 Kırmızı Kart" },
  { v: "sub", label: "🔁 Oyuncu Değişikliği" },
  { v: "info", label: "ℹ️ Bilgi" },
];

// Önemli dakika tipine göre değişen giriş alanları
function momentFields(type: string): string {
  if (type === "sub") {
    return /* html */ `
      <input type="text" id="mo-out" placeholder="Çıkan oyuncu">
      <input type="text" id="mo-in" placeholder="Giren oyuncu">`;
  }
  if (type === "info") {
    return `<input type="text" id="mo-text" placeholder="Açıklama (örn. penaltı kaçtı)">`;
  }
  // sarı / kırmızı kart → oyuncu adı
  return `<input type="text" id="mo-player" placeholder="Oyuncu adı">`;
}

function openUpdateModal(id: string): void {
  const m = findMatch(id);
  if (!m) return;
  const [s1, s2] = score(m);

  const goalItems = m.goals
    .slice()
    .sort((a, b) => a.minute - b.minute)
    .map(
      (g) => /* html */ `
        <li>
          <span class="gl-min">${g.minute}'</span>
          <span class="gl-team">${esc(g.team === 1 ? m.team1 : m.team2)}</span>
          <span class="gl-player">${esc(g.player)}</span>
          <button class="gl-x" data-action="del-goal" data-id="${m.id}" data-gid="${g.id}">×</button>
        </li>`
    )
    .join("");

  const momentItems = m.moments
    .slice()
    .sort((a, b) => a.minute - b.minute)
    .map((mo) => {
      const who = mo.team === 1 ? m.team1 : mo.team === 2 ? m.team2 : "—";
      return /* html */ `
        <li>
          <span class="gl-min">${mo.minute}'</span>
          <span class="gl-team">${esc(who)}</span>
          <span class="gl-player">${esc(mo.text)}</span>
          <button class="gl-x" data-action="del-moment" data-id="${m.id}" data-moid="${mo.id}">×</button>
        </li>`;
    })
    .join("");

  openModal(/* html */ `
    ${modalHead(`Maçı Güncelle — ${m.team1} ${s1}-${s2} ${m.team2}`)}
    <div class="modal__body">

      <section class="msec">
        <h3>Gol Ekle</h3>
        <div class="inline-form">
          <select id="g-team">${teamOptions(m, 1)}</select>
          <input type="text" id="g-player" placeholder="Atan oyuncu">
          <input type="number" id="g-min" placeholder="Dk" class="w-min">
          <button class="btn primary" data-action="add-goal" data-id="${m.id}">Ekle</button>
        </div>
        <ul class="gl-list">${goalItems || '<li class="muted">Henüz gol yok.</li>'}</ul>
      </section>

      <section class="msec">
        <h3>İstatistikler</h3>
        <div class="stat-edit">
          <div class="stat-edit__head">
            <span>${esc(m.team1)}</span><span></span><span>${esc(m.team2)}</span>
          </div>
          ${statEditRows(m)}
        </div>
      </section>

      <section class="msec">
        <h3>Önemli Dakikalar</h3>
        <div class="inline-form">
          <input type="number" id="mo-min" placeholder="Dk" class="w-min">
          <select id="mo-type">${MOMENT_TYPES.map((t) => `<option value="${t.v}">${t.label}</option>`).join("")}</select>
          <select id="mo-team">
            <option value="1">${esc(m.team1)}</option>
            <option value="2">${esc(m.team2)}</option>
            <option value="0">Nötr</option>
          </select>
          <span id="mo-fields">${momentFields(MOMENT_TYPES[0].v)}</span>
          <button class="btn primary" data-action="add-moment" data-id="${m.id}">Ekle</button>
        </div>
        <ul class="gl-list">${momentItems || '<li class="muted">Henüz önemli dakika yok.</li>'}</ul>
      </section>

    </div>
    <div class="modal__foot">
      <button class="btn" data-action="close-modal">Kapat</button>
      <button class="btn primary" data-action="save-update" data-id="${m.id}">Güncelle</button>
    </div>`);
}

// İşlem sırasında çift tıklamayı önle
let busy = false;

async function onClick(e: MouseEvent): Promise<void> {
  const target = e.target as HTMLElement;

  if (target.id === "modalRoot") {
    closeModal();
    return;
  }

  const btn = target.closest<HTMLElement>("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action!;
  const id = btn.dataset.id || "";

  // Senkron aksiyonlar (modal aç/kapa, kategori değiş)
  switch (action) {
    case "cat":
      currentCat = (btn.dataset.cat as Category) || "maclar";
      renderMain();
      return;
    case "open-add-match":
      openAddMatchModal();
      return;
    case "open-add-news":
      openNewsModal();
      return;
    case "open-edit-news":
      openNewsModal(id);
      return;
    case "open-add-edit":
      openEditEditorModal();
      return;
    case "open-edit-edit":
      openEditEditorModal(id);
      return;
    case "pick-edit-video":
      el<HTMLInputElement>("#editVideoInput")?.click();
      return;
    case "remove-edit-video":
      editItemVideo = "";
      updateEditVideoArea();
      return;
    case "open-comments":
      openCommentsModal(id);
      return;
    case "remove-cover":
      editCover = "";
      updateCoverArea();
      return;
    case "open-update":
      openUpdateModal(id);
      return;
    case "nb-add-text":
      appendBlock(textBlockHTML(uid()));
      return;
    case "nb-add-image":
      appendBlock(imageBlockHTML(uid()));
      return;
    case "nb-add-video":
      appendBlock(videoBlockHTML(uid()));
      return;
    case "nb-add-audio":
      appendBlock(audioBlockHTML(uid()));
      return;
    case "nb-del":
      target.closest<HTMLElement>(".nb-block")?.remove();
      return;
    case "pick-cover":
      el<HTMLInputElement>("#coverInput")?.click();
      return;
    case "crop-cancel":
      closeCropper();
      return;
    case "close-modal":
      closeModal();
      return;
  }

  // Async aksiyonlar (API çağrısı)
  if (busy) return;
  busy = true;

  try {
    switch (action) {
      case "submit-add-match": {
        const team1 = val("#f-team1");
        const team2 = val("#f-team2");
        if (!team1 || !team2) {
          alert("Lütfen her iki takım adını da girin.");
          return;
        }
        await addMatch({
          date: val("#f-date") || todayISO(),
          time: val("#f-time") || "00:00",
          team1,
          team2,
        });
        closeModal();
        currentCat = "maclar";
        renderMain();
        break;
      }

      case "crop-apply": {
        if (!cropper) break;
        const canvas = cropper.getCroppedCanvas({ maxWidth: 1600, maxHeight: 900 });
        editCover = await uploadImage(canvasToDataURL(canvas, 0.85));
        updateCoverArea();
        closeCropper();
        break;
      }

      case "submit-news": {
        const title = val("#news-title");
        if (!title) {
          alert("Lütfen bir başlık girin.");
          return;
        }
        const payload = {
          title,
          cover: editCover,
          date: val("#news-date") || todayISO(),
          blocks: readBlocks(),
        };
        if (editNewsId) await updateNews(editNewsId, payload);
        else await addNews(payload);
        closeModal();
        currentCat = "haberler";
        renderMain();
        break;
      }

      case "submit-edit": {
        const title = val("#edit-title");
        if (!title) {
          alert("Lütfen bir başlık girin.");
          return;
        }
        if (!editItemVideo) {
          alert("Lütfen bir video yükleyin.");
          return;
        }
        const payload = {
          title,
          desc: el<HTMLTextAreaElement>("#edit-desc")?.value.trim() ?? "",
          video: editItemVideo,
          date: val("#edit-date") || todayISO(),
        };
        if (editItemId) await updateEdit(editItemId, payload);
        else await addEdit(payload);
        closeModal();
        currentCat = "editler";
        renderMain();
        break;
      }

      case "delete-edit":
        if (confirm("Bu edit silinsin mi?")) {
          await removeEdit(id);
          renderMain();
        }
        break;

      case "add-goal": {
        const player = val("#g-player");
        const minute = parseInt(val("#g-min"), 10);
        if (!player || isNaN(minute)) {
          alert("Oyuncu adı ve dakika gerekli.");
          return;
        }
        const stats = readStats();
        await setStats(id, stats);
        await addGoal(id, { team: Number(val("#g-team")) as TeamSide, player, minute });
        openUpdateModal(id);
        break;
      }

      case "del-goal": {
        const stats = readStats();
        await setStats(id, stats);
        await removeGoal(id, btn.dataset.gid!);
        openUpdateModal(id);
        break;
      }

      case "add-moment": {
        const minute = parseInt(val("#mo-min"), 10);
        if (isNaN(minute)) {
          alert("Lütfen dakika girin.");
          return;
        }
        const type = val("#mo-type") as MomentType;
        let text = "";
        if (type === "sub") {
          const out = val("#mo-out");
          const inp = val("#mo-in");
          if (!out || !inp) {
            alert("Çıkan ve giren oyuncuyu girin.");
            return;
          }
          text = `${out} ▸ ${inp}`;
        } else if (type === "info") {
          text = val("#mo-text");
          if (!text) {
            alert("Açıklama girin.");
            return;
          }
        } else {
          // sarı / kırmızı kart
          text = val("#mo-player");
          if (!text) {
            alert("Oyuncu adını girin.");
            return;
          }
        }
        const stats = readStats();
        await setStats(id, stats);
        await addMoment(id, {
          minute,
          type,
          team: Number(val("#mo-team")) as TeamSide | 0,
          text,
        });
        openUpdateModal(id);
        break;
      }

      case "del-moment": {
        const stats = readStats();
        await setStats(id, stats);
        await removeMoment(id, btn.dataset.moid!);
        openUpdateModal(id);
        break;
      }

      case "save-update": {
        const stats = readStats();
        await setStats(id, stats);
        closeModal();
        renderMain();
        break;
      }

      case "finish-match":
        if (confirm("Maç bitirilsin mi? Geçmiş maçlara taşınacak.")) {
          await finishMatch(id);
          closeModal();
          renderMain();
        }
        break;

      case "delete-match":
        if (confirm("Bu maç silinsin mi? Bu işlem geri alınamaz.")) {
          await deleteMatch(id);
          renderMain();
        }
        break;

      case "delete-news":
        if (confirm("Bu haber silinsin mi?")) {
          await removeNews(id);
          renderMain();
        }
        break;

      case "admin-del-comment":
        if (confirm("Bu yorum silinsin mi?")) {
          await removeComment(id, btn.dataset.cid!, true);
          openCommentsModal(id);
          renderMain();
        }
        break;

      case "admin-del-chat":
        if (confirm("Bu mesaj silinsin mi?")) {
          await removeChatMessage(id, true);
          // liste subscribeChat ile otomatik güncellenir
        }
        break;

      case "toggle-chat": {
        const next = !getSettings().chatEnabled;
        await setSettings({ chatEnabled: next });
        renderMain();
        break;
      }

      case "toggle-voice": {
        const next = !getSettings().voiceEnabled;
        if (!next && !confirm("Sesli sohbet kapatılsın mı? Açık tüm odalar anında kapanacak."))
          break;
        await setSettings({ voiceEnabled: next });
        renderMain();
        break;
      }

      case "close-voice-room":
        if (confirm("Bu sesli oda kapatılsın mı?")) {
          await closeVoiceRoom(id);
          renderAdminVoiceList();
        }
        break;
    }
  } finally {
    busy = false;
  }
}

// Dosya seçme (kapak + ara resim) olayları
async function onChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;

  // Önemli dakika tipi değişince ilgili giriş alanlarını değiştir
  if (input.id === "mo-type") {
    const fields = el("#mo-fields");
    if (fields) fields.innerHTML = momentFields(input.value);
    return;
  }

  const file = input.files?.[0];
  if (!file) return;

  if (input.dataset.action === "cover-input") {
    // Kapak → 16:9 kırpma ekranı
    openCropper(await fileToDataURL(file));
    input.value = "";
    return;
  }

  if (input.dataset.action === "edit-vid-input") {
    // Edit videosu → doğrudan (olduğu gibi) yüklenir
    const area = el("#editVideoArea");
    const setP = area ? mountProgress(area, "Video yükleniyor") : undefined;
    try {
      editItemVideo = await uploadVideo(file, setP);
    } catch {
      alert("Video yüklenemedi, tekrar dene.");
    }
    updateEditVideoArea();
    input.value = "";
    return;
  }

  if (input.dataset.action === "nb-img-input") {
    // Ara resim → kırpma yok, doğrudan küçültüp yükle
    const block = input.closest<HTMLElement>(".nb-block");
    const prev = block?.querySelector<HTMLElement>(".nb-img-prev");
    if (prev) prev.innerHTML = `<span class="nb-img-empty">Yükleniyor…</span>`;
    try {
      const small = await resizeDataURL(await fileToDataURL(file), 1600, 0.85);
      const src = await uploadImage(small);
      if (block) block.dataset.src = src;
      if (prev) prev.innerHTML = `<img src="${asset(src)}" alt="">`;
    } catch {
      if (prev) prev.innerHTML = `<span class="nb-img-empty">Hata! Tekrar seç</span>`;
    }
    input.value = "";
    return;
  }

  if (input.dataset.action === "nb-vid-input") {
    // Video → resim gibi doğrudan (olduğu gibi) yüklenir, küçültme yok
    const block = input.closest<HTMLElement>(".nb-block");
    const prev = block?.querySelector<HTMLElement>(".nb-img-prev");
    const setP = prev ? mountProgress(prev, "Video yükleniyor") : undefined;
    try {
      const src = await uploadVideo(file, setP);
      if (block) block.dataset.src = src;
      if (prev) prev.innerHTML = `<video src="${asset(src)}" controls preload="metadata"></video>`;
    } catch {
      if (prev) prev.innerHTML = `<span class="nb-img-empty">Hata! Tekrar seç</span>`;
    }
    input.value = "";
    return;
  }

  if (input.dataset.action === "nb-aud-input") {
    // Ses → resim gibi doğrudan (olduğu gibi) yüklenir
    const block = input.closest<HTMLElement>(".nb-block");
    const prev = block?.querySelector<HTMLElement>(".nb-img-prev");
    const setP = prev ? mountProgress(prev, "Ses yükleniyor") : undefined;
    try {
      const src = await uploadAudio(file, setP);
      if (block) block.dataset.src = src;
      if (prev) prev.innerHTML = `<audio src="${asset(src)}" controls preload="metadata"></audio>`;
    } catch {
      if (prev) prev.innerHTML = `<span class="nb-img-empty">Hata! Tekrar seç</span>`;
    }
    input.value = "";
  }
}

export function setupAdmin(): () => void {
  currentCat = "maclar";
  editNewsId = null;
  editCover = "";
  editItemId = null;
  editItemVideo = "";
  const root = el("#adminRoot");
  if (!root) return () => {};
  root.addEventListener("click", onClick as unknown as EventListener);
  root.addEventListener("change", onChange as unknown as EventListener);
  renderMain();
  // Admin sayfasından çıkışta sohbet/sesli yoklamalarını kapat
  return () => {
    stopAdminChat();
    stopAdminVoice();
  };
}
