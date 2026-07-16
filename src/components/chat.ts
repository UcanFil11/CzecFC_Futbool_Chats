// Czech FC — Canlı sohbet sayfası (#/sohbet)
// WhatsApp tarzı: en yeni 200 mesaj, polling ile anlık yenilenir.
// Görünen ad sunucuda tutulur; 1 saatte bir değiştirilebilir.

import {
  editChatMessage,
  getChat,
  loadChat,
  removeChatMessage,
  sendChatMessage,
  setChatPolling,
  setDisplayName,
  setProfilePhoto,
  subscribeChat,
  uploadAudio,
  uploadDocument,
  uploadImage,
  uploadVideo,
} from "../store";
import { esc } from "../utils";
import { asset } from "../assets";
import { fileToDataURL, resizeDataURL } from "../image";
import { openImageEditor, openLightbox, openSquareCropper } from "./imageEditor";
import { mountProgress } from "./progress";

// Gönderilmeyi bekleyen ek. Sayfaya her girişte sıfırlanır.
// Resim: dataURL (gönderirken yüklenir). Video/ses: seçilince yüklenir, yolu tutulur.
let pendingImage: string | null = null;
let pendingMedia:
  | { type: "video" | "audio"; src: string }
  | { type: "document"; src: string; fileName: string }
  | null = null;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** epoch ms → "14:30" */
function clock(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Kalan süreyi okunur biçime çevirir. */
function remain(ms: number): string {
  const min = Math.ceil(ms / 60000);
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h} sa ${m} dk` : `${h} saat`;
  }
  if (min >= 1) return `${min} dk`;
  return `${Math.max(1, Math.ceil(ms / 1000))} sn`;
}

/** API hata nesnesinden okunur mesaj çıkarır. */
function apiErr(e: unknown): string {
  const msg = String((e as Error)?.message || "");
  const m = msg.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const o = JSON.parse(m[0]);
      if (o.error) return o.error;
    } catch {
      /* yoksay */
    }
  }
  return "Bir hata oldu, tekrar dene.";
}

function nl2br(s: string): string {
  return esc(s).replace(/\n/g, "<br>");
}

/** Yuvarlak avatar: profil fotoğrafı varsa resim, yoksa ad baş harfi. */
function avatarHTML(name: string, photo: string): string {
  const ini = esc((name.trim()[0] || "?").toUpperCase());
  return photo
    ? `<img class="msg__avatar" src="${asset(photo)}" alt="${esc(name)}" loading="lazy" />`
    : `<span class="msg__avatar msg__avatar--txt">${ini}</span>`;
}

/** Sohbet sayfasının iskeleti. */
export function renderChatPage(): string {
  return /* html */ `
    <main class="chat-page">
      <div class="chat-head">
        <h1>Sohbet</h1>
        <p>Takım sohbeti — son 200 mesaj</p>
      </div>

      <div class="chat-messages" id="chatMessages">
        <div class="chat-empty">Yükleniyor…</div>
      </div>

      <div class="chat-footer">
        <div class="chat-namebar">
          <button type="button" class="chat-name-btn" id="chatNameBtn">
            <span class="chat-name-dot"></span>
            <span id="chatNameLabel">ad seç</span>
          </button>
        </div>

        <div class="chat-preview" id="chatPreview" hidden>
          <div class="chat-preview-media" id="chatPreviewMedia"></div>
          <button type="button" class="chat-preview-x" id="chatPreviewX" aria-label="Kaldır">✕</button>
        </div>

        <div class="chat-disabled" id="chatDisabled" hidden>🔒 Sohbet yönetici tarafından kapatıldı.</div>

        <div class="chat-input-row">
          <button type="button" class="chat-voice" id="chatVoiceBtn" aria-label="Sesli sohbet" title="Sesli sohbete git">🎙️</button>
          <button type="button" class="chat-plus" id="chatPlus" aria-label="Dosya ekle" title="Resim, video, ses veya dosya ekle">＋</button>
          <input type="file" id="chatFile" hidden />
          <textarea class="chat-textarea" id="chatText" rows="1" placeholder="Mesaj yaz…" maxlength="2000"></textarea>
          <button type="button" class="chat-send" id="chatSend" aria-label="Gönder">Gönder</button>
        </div>
      </div>
    </main>
  `;
}

/** Gönderilen dosya için "tam boyut indir" düğmesi (aynı origin → tarayıcı indirir). */
function dlBtn(src: string): string {
  const base = src.split("/").pop() || "dosya";
  return `<a class="msg__dl" href="${asset(src)}" download="czechfc-${base}" title="Tam boyut indir" aria-label="İndir">⬇</a>`;
}

function messageHTML(m: import("../types").ChatMessage): string {
  const media = m.image
    ? `<div class="msg__media">
         <img class="msg__img" src="${asset(m.image)}" alt="paylaşılan resim" loading="lazy" />
         ${dlBtn(m.image)}
       </div>`
    : m.video
      ? `<div class="msg__media">
           <video class="msg__video" src="${asset(m.video)}" controls preload="metadata" playsinline></video>
           ${dlBtn(m.video)}
         </div>`
      : m.audio
        ? `<div class="msg__media msg__media--audio">
             <audio class="msg__audio" src="${asset(m.audio)}" controls preload="metadata"></audio>
             ${dlBtn(m.audio)}
           </div>`
        : m.file
          ? `<a class="msg__file" href="${asset(m.file)}" download="${esc(m.fileName || "dosya")}" title="İndir">
               <span class="msg__file-ic">📄</span>
               <span class="msg__file-name">${esc(m.fileName || "dosya")}</span>
               <span class="msg__file-dl">⬇</span>
             </a>`
          : "";
  const text = m.text ? `<div class="msg__text">${nl2br(m.text)}</div>` : "";
  const name = m.mine ? "" : `<div class="msg__name">${esc(m.name)}</div>`;
  const avatar = m.mine ? "" : avatarHTML(m.name, m.photo || "");
  const acts = m.mine
    ? /* html */ `
      <div class="msg__acts">
        <button type="button" class="msg__act" data-mact="edit">Düzenle</button>
        <button type="button" class="msg__act" data-mact="del">Sil</button>
      </div>`
    : "";
  return /* html */ `
    <div class="msg ${m.mine ? "mine" : ""}" data-id="${m.id}" data-text="${esc(m.text)}">
      ${avatar}
      <div class="msg__bubble">
        ${name}${media}${text}
        <div class="msg__time">${clock(m.createdAt)}</div>
        ${acts}
      </div>
    </div>`;
}

/** Mesaj düzenleme penceresi. */
function openEditModal(id: string, current: string): void {
  document.querySelector(".chat-name-overlay")?.remove();
  const ov = document.createElement("div");
  ov.className = "chat-name-overlay";
  ov.innerHTML = /* html */ `
    <div class="chat-name-card">
      <h3>Mesajı düzenle</h3>
      <textarea class="chat-edit-textarea" maxlength="2000" placeholder="Mesaj..."></textarea>
      <div class="chat-name-err" hidden></div>
      <div class="chat-name-actions">
        <button type="button" class="btn-ghost" data-ne="cancel">İptal</button>
        <button type="button" class="btn-primary" data-ne="save">Kaydet</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const ta = ov.querySelector("textarea") as HTMLTextAreaElement;
  const err = ov.querySelector(".chat-name-err") as HTMLElement;
  const saveBtn = ov.querySelector('[data-ne="save"]') as HTMLButtonElement;
  ta.value = current;
  ta.focus();

  const close = () => ov.remove();
  const save = async () => {
    const v = ta.value.trim();
    if (!v) {
      err.textContent = "Mesaj boş olamaz.";
      err.hidden = false;
      return;
    }
    saveBtn.disabled = true;
    try {
      await editChatMessage(id, v);
      close();
    } catch (e) {
      err.textContent = apiErr(e);
      err.hidden = false;
      saveBtn.disabled = false;
    }
  };
  saveBtn.addEventListener("click", save);
  ov.querySelector('[data-ne="cancel"]')?.addEventListener("click", close);
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      save();
    }
  });
}

/** Sohbeti kurar; sayfadan çıkışta çağrılacak temizleyiciyi döndürür. */
export function setupChat(): () => void {
  pendingImage = null;
  pendingMedia = null;

  const box = document.getElementById("chatMessages") as HTMLElement | null;
  const ta = document.getElementById("chatText") as HTMLTextAreaElement | null;
  const sendBtn = document.getElementById("chatSend") as HTMLButtonElement | null;
  const plusBtn = document.getElementById("chatPlus") as HTMLButtonElement | null;
  const fileInp = document.getElementById("chatFile") as HTMLInputElement | null;
  const preview = document.getElementById("chatPreview") as HTMLElement | null;
  const previewMedia = document.getElementById("chatPreviewMedia") as HTMLElement | null;
  const previewX = document.getElementById("chatPreviewX") as HTMLButtonElement | null;
  const nameBtn = document.getElementById("chatNameBtn") as HTMLButtonElement | null;
  const nameLabel = document.getElementById("chatNameLabel") as HTMLElement | null;

  if (!box || !ta || !sendBtn) return () => {};

  // ---- Mesaj listesi çizimi ----
  function nearBottom(): boolean {
    if (!box) return true;
    return box.scrollTop + box.clientHeight >= box.scrollHeight - 80;
  }
  function scrollToBottom(): void {
    if (box) box.scrollTop = box.scrollHeight;
  }
  function renderMessages(forceStick = false): void {
    if (!box) return;
    const stick = forceStick || nearBottom();
    const { messages } = getChat();
    box.innerHTML = messages.length
      ? messages.map(messageHTML).join("")
      : `<div class="chat-empty">Henüz mesaj yok — ilk mesajı sen yaz! 👋</div>`;
    if (stick) scrollToBottom();
  }

  // ---- Görünen ad şeridi ----
  function renderNameBar(): void {
    if (!nameLabel || !nameBtn) return;
    const me = getChat().me;
    nameLabel.textContent = me.name || "ad seç";
    const locked = me.name && me.nextNameChangeAt > Date.now();
    nameBtn.classList.toggle("locked", !!locked);
    nameBtn.title = locked
      ? `Adını ${remain(me.nextNameChangeAt - Date.now())} sonra değiştirebilirsin`
      : "Görünen adı değiştir";
  }

  // ---- Ad belirleme/değiştirme + profil fotoğrafı penceresi ----
  function openNameModal(force: boolean): void {
    const me = getChat().me;
    // Ad kilitli olabilir (1 saat kuralı) ama pencere yine açılır → profil fotoğrafı
    // değiştirmek her zaman mümkün (cooldown'a tabi değil).
    const locked = !force && !!me.name && me.nextNameChangeAt > Date.now();
    const showPP = !force && !!me.name; // pp bölümü ad belirlendikten sonra görünür

    document.querySelector(".chat-name-overlay")?.remove();
    const ov = document.createElement("div");
    ov.className = "chat-name-overlay";
    ov.innerHTML = /* html */ `
      <div class="chat-name-card">
        <h3>${force ? "Sohbete katıl" : "Profil"}</h3>
        <p>${
          force
            ? "Mesajlarında görünecek bir ad seç."
            : locked
              ? `Adını ${remain(me.nextNameChangeAt - Date.now())} sonra değiştirebilirsin.`
              : "Görünen adını 1 saatte bir değiştirebilirsin."
        }</p>
        <input class="chat-name-input" maxlength="20" placeholder="Görünen ad" value="${esc(me.name)}" ${
          locked ? "disabled" : ""
        } />
        <div class="chat-name-err" hidden></div>
        <div class="chat-name-actions">
          ${force ? "" : `<button type="button" class="btn-ghost" data-na="cancel">Kapat</button>`}
          <button type="button" class="btn-primary" data-na="save" ${locked ? "disabled" : ""}>Kaydet</button>
        </div>
        ${
          showPP
            ? /* html */ `
        <div class="pp-section">
          <div class="pp-label">Profil fotoğrafı</div>
          <div class="pp-row">
            <div class="pp-preview" id="ppPreview"></div>
            <div class="pp-btns">
              <button type="button" class="btn-ghost" data-na="pp-pick">Fotoğraf seç</button>
              <button type="button" class="btn-ghost pp-del" data-na="pp-del" hidden>Kaldır</button>
            </div>
          </div>
          <div class="pp-err chat-name-err" hidden></div>
          <input type="file" accept="image/*" id="ppFile" hidden />
        </div>`
            : ""
        }
      </div>`;
    document.body.appendChild(ov);
    const input = ov.querySelector(".chat-name-input") as HTMLInputElement;
    const err = ov.querySelector(".chat-name-err") as HTMLElement;
    const saveBtn = ov.querySelector('[data-na="save"]') as HTMLButtonElement;
    if (!locked) input.focus();

    const close = () => ov.remove();
    const save = async () => {
      const val = input.value.trim();
      if (val.length < 2) {
        err.textContent = "İsim en az 2 karakter olmalı.";
        err.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await setDisplayName(val);
        renderNameBar();
        close();
        ta?.focus();
      } catch (e) {
        err.textContent = apiErr(e);
        err.hidden = false;
        saveBtn.disabled = false;
      }
    };
    if (!locked) {
      saveBtn.addEventListener("click", save);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        }
      });
    }
    ov.querySelector('[data-na="cancel"]')?.addEventListener("click", close);

    // ---- Profil fotoğrafı ----
    if (showPP) {
      const ppFile = ov.querySelector("#ppFile") as HTMLInputElement;
      const ppErr = ov.querySelector(".pp-err") as HTMLElement;
      let ppBusy = false;
      const renderPP = () => {
        const prev = ov.querySelector("#ppPreview") as HTMLElement;
        const delBtn = ov.querySelector('[data-na="pp-del"]') as HTMLButtonElement;
        const photo = getChat().me.photo;
        prev.innerHTML = photo
          ? `<img src="${asset(photo)}" alt="profil fotoğrafı" />`
          : `<span class="pp-empty">${esc((getChat().me.name.trim()[0] || "?").toUpperCase())}</span>`;
        delBtn.hidden = !photo;
      };
      renderPP();
      ov.querySelector('[data-na="pp-pick"]')?.addEventListener("click", () => ppFile.click());
      ov.querySelector('[data-na="pp-del"]')?.addEventListener("click", async () => {
        if (ppBusy) return;
        ppBusy = true;
        ppErr.hidden = true;
        try {
          await setProfilePhoto(null);
          renderPP();
        } catch (e) {
          ppErr.textContent = apiErr(e);
          ppErr.hidden = false;
        } finally {
          ppBusy = false;
        }
      });
      ppFile.addEventListener("change", async () => {
        const f = ppFile.files?.[0];
        ppFile.value = "";
        if (!f) return;
        let raw: string;
        try {
          raw = await fileToDataURL(f);
        } catch {
          ppErr.textContent = "Resim okunamadı.";
          ppErr.hidden = false;
          return;
        }
        // Zorunlu kare kırpma → sunucuya yükle
        openSquareCropper(raw, async (cropped) => {
          if (ppBusy) return;
          ppBusy = true;
          ppErr.hidden = true;
          try {
            await setProfilePhoto(cropped);
            renderPP();
          } catch (e) {
            ppErr.textContent = apiErr(e);
            ppErr.hidden = false;
          } finally {
            ppBusy = false;
          }
        });
      });
    }

    // force değilse dışına tıklayınca kapat
    if (!force) {
      ov.addEventListener("click", (e) => {
        if (e.target === ov) close();
      });
    }
  }

  // ---- Ek (resim/video/ses) önizleme ----
  function showImagePreview(dataUrl: string): void {
    pendingImage = dataUrl;
    pendingMedia = null;
    if (previewMedia) {
      previewMedia.innerHTML = /* html */ `
        <img id="chatPreviewImg" alt="seçilen resim" title="Düzenlemek için tıkla" />
        <span class="chat-preview-edit">✎ Düzenle</span>`;
      const img = previewMedia.querySelector("#chatPreviewImg") as HTMLImageElement;
      img.src = dataUrl;
      img.addEventListener("click", () => {
        if (pendingImage) openImageEditor(pendingImage, showImagePreview);
      });
    }
    if (preview) preview.hidden = false;
  }
  function showMediaPreview(type: "video" | "audio", src: string): void {
    pendingImage = null;
    pendingMedia = { type, src };
    if (previewMedia) {
      previewMedia.innerHTML =
        type === "video"
          ? `<video src="${asset(src)}" controls preload="metadata"></video>`
          : `<audio src="${asset(src)}" controls preload="metadata"></audio>`;
    }
    if (preview) preview.hidden = false;
  }
  function showDocPreview(src: string, fileName: string): void {
    pendingImage = null;
    pendingMedia = { type: "document", src, fileName };
    if (previewMedia) {
      previewMedia.innerHTML = /* html */ `
        <div class="chat-doc-prev">
          <span class="chat-doc-ic">📄</span>
          <span class="chat-doc-name">${esc(fileName)}</span>
        </div>`;
    }
    if (preview) preview.hidden = false;
  }
  function showUploading(label: string): (percent: number) => void {
    if (preview) preview.hidden = false;
    return previewMedia ? mountProgress(previewMedia, label) : () => {};
  }
  function clearPreview(): void {
    pendingImage = null;
    pendingMedia = null;
    if (preview) preview.hidden = true;
    if (previewMedia) previewMedia.innerHTML = "";
    if (fileInp) fileInp.value = "";
  }

  // ---- Otomatik büyüyen textarea ----
  function autoGrow(): void {
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 160) + "px";
  }

  // ---- Gönderme ----
  let sending = false;
  async function send(): Promise<void> {
    if (sending) return;
    if (getChat().chatEnabled === false) {
      alert("Sohbet şu anda kapalı.");
      return;
    }
    const text = ta!.value.trim();
    if (!text && !pendingImage && !pendingMedia) return;
    if (!getChat().me.name) {
      openNameModal(true);
      return;
    }
    sending = true;
    sendBtn!.disabled = true;
    try {
      const payload: {
        text: string;
        image?: string;
        video?: string;
        audio?: string;
        file?: string;
        fileName?: string;
      } = { text };
      if (pendingImage) payload.image = await uploadImage(pendingImage);
      else if (pendingMedia?.type === "video") payload.video = pendingMedia.src;
      else if (pendingMedia?.type === "audio") payload.audio = pendingMedia.src;
      else if (pendingMedia?.type === "document") {
        payload.file = pendingMedia.src;
        payload.fileName = pendingMedia.fileName;
      }
      await sendChatMessage(payload);
      ta!.value = "";
      autoGrow();
      clearPreview();
      renderMessages(true);
    } catch (e) {
      alert(apiErr(e));
    } finally {
      sending = false;
      sendBtn!.disabled = false;
      ta!.focus();
    }
  }

  // ---- Olay bağlama ----
  sendBtn.addEventListener("click", send);
  ta.addEventListener("input", autoGrow);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  plusBtn?.addEventListener("click", () => {
    if (!getChat().me.name) {
      openNameModal(true);
      return;
    }
    fileInp?.click();
  });
  fileInp?.addEventListener("change", async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    const kind = f.type.startsWith("image/")
      ? "image"
      : f.type.startsWith("video/")
        ? "video"
        : f.type.startsWith("audio/")
          ? "audio"
          : "document";
    if (kind === "image") {
      try {
        const raw = await fileToDataURL(f);
        const small = await resizeDataURL(raw, 1280, 0.82);
        showImagePreview(small);
      } catch {
        alert("Resim okunamadı.");
      }
    } else if (kind === "video" || kind === "audio") {
      // Video/ses → olduğu gibi hemen yüklenir (ilerleme çubuğuyla), önizlemede oynatılır
      const setP = showUploading(kind === "video" ? "Video yükleniyor" : "Ses yükleniyor");
      try {
        const src = kind === "video" ? await uploadVideo(f, setP) : await uploadAudio(f, setP);
        showMediaPreview(kind, src);
      } catch {
        clearPreview();
        alert(kind === "video" ? "Video yüklenemedi." : "Ses yüklenemedi.");
      }
    } else {
      // Belge/dosya → olduğu gibi yüklenir, önizlemede ad + ikon görünür
      const setP = showUploading("Dosya yükleniyor");
      try {
        const src = await uploadDocument(f, setP);
        showDocPreview(src, f.name);
      } catch {
        clearPreview();
        alert("Dosya yüklenemedi.");
      }
    }
    fileInp.value = "";
  });
  previewX?.addEventListener("click", clearPreview);
  nameBtn?.addEventListener("click", () => openNameModal(false));

  // Sesli sohbet sayfasına git
  document.getElementById("chatVoiceBtn")?.addEventListener("click", () => {
    location.hash = "#/sesli";
  });

  // ---- Sohbet açık/kapalı durumu ----
  const disabledNote = document.getElementById("chatDisabled") as HTMLElement | null;
  function applyChatEnabled(): void {
    const off = getChat().chatEnabled === false;
    if (disabledNote) disabledNote.hidden = !off;
    if (ta) {
      ta.disabled = off;
      ta.placeholder = off ? "Sohbet kapalı" : "Mesaj yaz…";
    }
    if (sendBtn) sendBtn.disabled = off;
    if (plusBtn) plusBtn.disabled = off;
  }

  // Mesajdaki resme basınca: pencere içinde büyüt (zoom/pan)
  box.addEventListener("click", (e) => {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>(".msg__img");
    if (img) openLightbox(img.src);
  });

  // Kendi mesajını düzenle / sil
  box.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-mact]");
    if (!b) return;
    const msgEl = b.closest<HTMLElement>(".msg");
    const id = msgEl?.dataset.id;
    if (!id) return;
    if (b.dataset.mact === "del") {
      if (!confirm("Mesajın silinsin mi?")) return;
      try {
        await removeChatMessage(id);
      } catch (err) {
        alert(apiErr(err));
      }
    } else {
      openEditModal(id, msgEl?.dataset.text || "");
    }
  });

  // ---- Canlı yenileme ----
  const unsub = subscribeChat(() => {
    renderMessages();
    renderNameBar();
    applyChatEnabled();
  });
  setChatPolling(true);

  // İlk yükleme
  loadChat()
    .then(() => {
      renderMessages(true);
      renderNameBar();
      applyChatEnabled();
      if (!getChat().me.name) openNameModal(true);
    })
    .catch(() => {
      if (box) box.innerHTML = `<div class="chat-empty">Sohbet yüklenemedi.</div>`;
    });

  // Düzenli ad şeridi tazeleme (cooldown geri sayımı için)
  const nameTimer = window.setInterval(renderNameBar, 30000);

  // Temizleyici
  return () => {
    setChatPolling(false);
    unsub();
    clearInterval(nameTimer);
    document.querySelector(".chat-name-overlay")?.remove();
  };
}
