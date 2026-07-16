// Resim araçları — gönderim öncesi düzenleme (boyama + kırpma) ve büyüteç (lightbox).

import "cropperjs/dist/cropper.css";
import Cropper from "cropperjs";

/* ------------------------------------------------------------------ */
/* Düzenleyici: üstüne çizim (boyama) + serbest kırpma                  */
/* ------------------------------------------------------------------ */

/**
 * Bir dataURL'i düzenleme penceresinde açar. Kullanıcı "Bitti" derse
 * sonucu JPEG dataURL olarak `onApply`'a verir.
 */
export function openImageEditor(src: string, onApply: (dataUrl: string) => void): void {
  document.querySelector(".img-editor-overlay")?.remove();

  const ov = document.createElement("div");
  ov.className = "img-editor-overlay";
  ov.innerHTML = /* html */ `
    <div class="img-editor">
      <div class="ie-head"><h3>Resmi Düzenle</h3></div>

      <div class="ie-stage">
        <canvas class="ie-canvas"></canvas>
        <div class="ie-crop" hidden><img class="ie-crop-img" alt="kırpılacak resim" /></div>
      </div>

      <div class="ie-tools" data-mode="draw">
        <label class="ie-tool" title="Fırça rengi">
          <span>Renk</span>
          <input type="color" class="ie-color" value="#ff3b30" />
        </label>
        <label class="ie-tool" title="Fırça kalınlığı">
          <span>Kalınlık</span>
          <input type="range" class="ie-size" min="2" max="48" value="10" />
        </label>
        <button type="button" class="ie-btn" data-ie="undo" title="Son çizimi geri al">↶ Geri al</button>
        <button type="button" class="ie-btn" data-ie="crop" title="Kırp">✂ Kırp</button>
      </div>

      <div class="ie-tools ie-crop-tools" data-mode="crop" hidden>
        <button type="button" class="ie-btn" data-ie="crop-cancel">İptal</button>
        <button type="button" class="ie-btn primary" data-ie="crop-apply">Kırp ve Kullan</button>
      </div>

      <div class="ie-foot">
        <button type="button" class="btn-ghost" data-ie="cancel">Vazgeç</button>
        <button type="button" class="btn-primary" data-ie="apply">Bitti</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  const canvas = ov.querySelector(".ie-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const cropWrap = ov.querySelector(".ie-crop") as HTMLElement;
  const cropImg = ov.querySelector(".ie-crop-img") as HTMLImageElement;
  const drawTools = ov.querySelector('[data-mode="draw"]') as HTMLElement;
  const cropTools = ov.querySelector('[data-mode="crop"]') as HTMLElement;
  const colorInp = ov.querySelector(".ie-color") as HTMLInputElement;
  const sizeInp = ov.querySelector(".ie-size") as HTMLInputElement;

  // Geri-al için çizim öncesi anlık görüntüler.
  const history: ImageData[] = [];
  const MAX_HISTORY = 20;

  // Resmi canvas'a yükle.
  const base = new Image();
  base.onload = () => {
    canvas.width = base.naturalWidth;
    canvas.height = base.naturalHeight;
    ctx.drawImage(base, 0, 0);
  };
  base.src = src;

  /* ---- Serbest çizim ---- */
  let drawing = false;
  let cropper: Cropper | null = null;

  function pos(e: PointerEvent): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.width,
      y: ((e.clientY - r.top) / r.height) * canvas.height,
    };
  }
  function pushHistory(): void {
    try {
      history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (history.length > MAX_HISTORY) history.shift();
    } catch {
      /* yoksay */
    }
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (cropper) return;
    drawing = true;
    pushHistory();
    canvas.setPointerCapture(e.pointerId);
    const p = pos(e);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = colorInp.value;
    ctx.lineWidth = Number(sizeInp.value);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    // tek tıkla nokta bırak
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  const endDraw = () => {
    drawing = false;
  };
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  /* ---- Mod geçişleri ---- */
  function enterCrop(): void {
    cropImg.src = canvas.toDataURL("image/png");
    canvas.hidden = true;
    cropWrap.hidden = false;
    drawTools.hidden = true;
    cropTools.hidden = false;
    cropper = new Cropper(cropImg, { viewMode: 1, autoCropArea: 1, background: false });
  }
  function leaveCrop(applyCrop: boolean): void {
    if (applyCrop && cropper) {
      const out = cropper.getCroppedCanvas({ maxWidth: 1600, maxHeight: 1600 });
      canvas.width = out.width;
      canvas.height = out.height;
      ctx.drawImage(out, 0, 0);
      history.length = 0; // kırpma sonrası geçmiş geçersiz
    }
    cropper?.destroy();
    cropper = null;
    cropWrap.hidden = true;
    canvas.hidden = false;
    cropTools.hidden = true;
    drawTools.hidden = false;
  }

  /* ---- Buton olayları ---- */
  const close = () => {
    cropper?.destroy();
    ov.remove();
  };
  ov.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === ov) {
      close();
      return;
    }
    const act = t.closest<HTMLElement>("[data-ie]")?.dataset.ie;
    if (!act) return;
    switch (act) {
      case "undo": {
        const last = history.pop();
        if (last) ctx.putImageData(last, 0, 0);
        break;
      }
      case "crop":
        enterCrop();
        break;
      case "crop-apply":
        leaveCrop(true);
        break;
      case "crop-cancel":
        leaveCrop(false);
        break;
      case "cancel":
        close();
        break;
      case "apply":
        onApply(canvas.toDataURL("image/jpeg", 0.85));
        close();
        break;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Kare kırpıcı — profil fotoğrafı için (zorunlu 1:1)                    */
/* ------------------------------------------------------------------ */

/**
 * Bir dataURL'i kare (1:1) kırpma penceresinde açar. "Kullan" denince
 * 512x512 JPEG dataURL'i `onApply`'a verir.
 */
export function openSquareCropper(src: string, onApply: (dataUrl: string) => void): void {
  document.querySelector(".img-editor-overlay")?.remove();

  const ov = document.createElement("div");
  ov.className = "img-editor-overlay";
  ov.innerHTML = /* html */ `
    <div class="img-editor pp-editor">
      <div class="ie-head"><h3>Profil fotoğrafını kırp (kare)</h3></div>
      <div class="ie-stage">
        <div class="ie-crop"><img class="ie-crop-img" alt="kırpılacak resim" /></div>
      </div>
      <div class="ie-foot">
        <button type="button" class="btn-ghost" data-pp="cancel">Vazgeç</button>
        <button type="button" class="btn-primary" data-pp="apply">Kullan</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  const cropImg = ov.querySelector(".ie-crop-img") as HTMLImageElement;
  let cropper: Cropper | null = null;
  cropImg.onload = () => {
    cropper?.destroy();
    cropper = new Cropper(cropImg, {
      viewMode: 1,
      aspectRatio: 1, // zorunlu kare
      autoCropArea: 1,
      background: false,
    });
  };
  cropImg.src = src;

  const close = () => {
    cropper?.destroy();
    ov.remove();
  };
  ov.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === ov) {
      close();
      return;
    }
    const act = t.closest<HTMLElement>("[data-pp]")?.dataset.pp;
    if (act === "cancel") close();
    else if (act === "apply" && cropper) {
      const out = cropper.getCroppedCanvas({ width: 512, height: 512, imageSmoothingQuality: "high" });
      onApply(out.toDataURL("image/jpeg", 0.85));
      close();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Büyüteç (lightbox): pencere içinde aç, yakınlaştır/uzaklaştır + kaydır */
/* ------------------------------------------------------------------ */

/** Bir resmi tam ekran katmanda açar; zoom + pan destekler. */
export function openLightbox(src: string): void {
  document.querySelector(".lightbox-overlay")?.remove();

  const ov = document.createElement("div");
  ov.className = "lightbox-overlay";
  ov.innerHTML = /* html */ `
    <button type="button" class="lb-close" aria-label="Kapat">✕</button>
    <div class="lb-stage">
      <img class="lb-img" src="${src}" alt="büyütülmüş resim" draggable="false" />
    </div>
    <div class="lb-controls">
      <button type="button" class="lb-btn" data-lb="out" aria-label="Uzaklaştır">−</button>
      <button type="button" class="lb-btn" data-lb="reset" aria-label="Sıfırla">⟲</button>
      <button type="button" class="lb-btn" data-lb="in" aria-label="Yakınlaştır">＋</button>
    </div>`;
  document.body.appendChild(ov);

  const img = ov.querySelector(".lb-img") as HTMLImageElement;

  let scale = 1;
  let tx = 0;
  let ty = 0;
  const MIN = 1;
  const MAX = 6;

  function apply(): void {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    img.style.cursor = scale > 1 ? "grab" : "zoom-in";
  }
  function setScale(next: number): void {
    scale = Math.min(MAX, Math.max(MIN, next));
    if (scale === 1) {
      tx = 0;
      ty = 0;
    }
    apply();
  }

  // Tekerlek ile zoom
  ov.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      setScale(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    },
    { passive: false }
  );

  // Çift tıkla yakınlaş / sıfırla
  img.addEventListener("dblclick", () => setScale(scale > 1 ? 1 : 2.5));

  // Sürükleyerek kaydır
  let dragging = false;
  let sx = 0;
  let sy = 0;
  img.addEventListener("pointerdown", (e) => {
    if (scale <= 1) return;
    dragging = true;
    sx = e.clientX - tx;
    sy = e.clientY - ty;
    img.style.cursor = "grabbing";
    img.setPointerCapture(e.pointerId);
  });
  img.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    tx = e.clientX - sx;
    ty = e.clientY - sy;
    apply();
  });
  const endDrag = () => {
    dragging = false;
    if (scale > 1) img.style.cursor = "grab";
  };
  img.addEventListener("pointerup", endDrag);
  img.addEventListener("pointercancel", endDrag);

  // İki parmakla yakınlaştırma (mobil)
  let pinchStart = 0;
  let pinchScale = 1;
  const touches = new Map<number, { x: number; y: number }>();
  ov.addEventListener("pointerdown", (e) => touches.set(e.pointerId, { x: e.clientX, y: e.clientY }));
  ov.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!pinchStart) {
        pinchStart = dist;
        pinchScale = scale;
      } else {
        setScale(pinchScale * (dist / pinchStart));
      }
    }
  });
  const dropTouch = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinchStart = 0;
  };
  ov.addEventListener("pointerup", dropTouch);
  ov.addEventListener("pointercancel", dropTouch);

  // Kontroller
  const close = () => {
    ov.remove();
    document.removeEventListener("keydown", onKey);
  };
  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") close();
  }
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.classList.contains("lb-stage") || t.classList.contains("lb-close")) {
      close();
      return;
    }
    const act = t.closest<HTMLElement>("[data-lb]")?.dataset.lb;
    if (act === "in") setScale(scale * 1.3);
    else if (act === "out") setScale(scale / 1.3);
    else if (act === "reset") setScale(1);
  });

  apply();
}
