// Video oynatıcı — pencere içinde pencere (modal) olarak açılır.
// Editler sayfasında bir videoya tıklayınca burası açılır.

import { esc } from "../utils";

/** Bir videoyu tam ekran katmanda (modal) açar ve oynatır. */
export function openVideoModal(src: string, title = ""): void {
  document.querySelector(".video-modal-overlay")?.remove();

  const ov = document.createElement("div");
  ov.className = "video-modal-overlay";
  ov.innerHTML = /* html */ `
    <div class="video-modal">
      <button type="button" class="vm-close" aria-label="Kapat">✕</button>
      <div class="vm-stage">
        <video class="vm-video" src="${src}" controls autoplay playsinline></video>
      </div>
      ${title ? `<div class="vm-title">${esc(title)}</div>` : ""}
    </div>`;
  document.body.appendChild(ov);

  const video = ov.querySelector(".vm-video") as HTMLVideoElement;

  const close = (): void => {
    try {
      video.pause();
    } catch {
      /* yoksay */
    }
    ov.remove();
    document.removeEventListener("keydown", onKey);
  };
  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") close();
  }
  document.addEventListener("keydown", onKey);

  // Dışına, sahneye ya da kapat düğmesine tıklayınca kapat
  ov.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.classList.contains("vm-stage") || t.closest(".vm-close")) close();
  });
}
