// Yükleme ilerleme çubuğu — video/ses yüklerken kullanılır.
// Bir kapsayıcıya çubuk yerleştirir; yüzdeyi güncelleyen fonksiyon döndürür.

/** Kapsayıcının içine ilerleme çubuğu koyar; `setPercent(0-100)` döndürür. */
export function mountProgress(container: HTMLElement, label = "Yükleniyor"): (percent: number) => void {
  container.innerHTML = /* html */ `
    <div class="uprog">
      <div class="uprog__bar"><div class="uprog__fill"></div></div>
      <div class="uprog__txt">${label} %0</div>
    </div>`;
  const fill = container.querySelector<HTMLElement>(".uprog__fill");
  const txt = container.querySelector<HTMLElement>(".uprog__txt");
  return (percent: number) => {
    const p = Math.max(0, Math.min(100, Math.round(percent)));
    if (fill) fill.style.width = `${p}%`;
    if (txt) txt.textContent = `${label} %${p}`;
  };
}
