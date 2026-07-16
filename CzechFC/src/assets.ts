// Base'e duyarlı varlık (asset) yolları.
// import.meta.env.BASE_URL, vite.config'teki `base` değerini taşır
// (örn. "/" ya da "/yeni/"). Böylece alt yolda yayında logo vb. kırılmaz.

export const BASE: string = import.meta.env.BASE_URL;

/** public/ içindeki bir dosyanın base'e göre tam yolunu döndürür. */
export function asset(path: string): string {
  return BASE + path.replace(/^\//, "");
}

export const logoUrl = asset("logo.png");
