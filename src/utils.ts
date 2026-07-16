import type { Match, MatchStats, StatKey, TeamSide } from "./types";
import { US_NEEDLE } from "./config";

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/** "YYYY-MM-DD" → "27 Haz 2026" */
export function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (isNaN(d.getTime())) return date;
  return dateFmt.format(d);
}

/** Skoru gollerden hesaplar: [team1, team2]. */
export function score(m: Match): [number, number] {
  let a = 0;
  let b = 0;
  for (const g of m.goals) {
    if (g.team === 1) a++;
    else b++;
  }
  return [a, b];
}

/** Hangi taraf "bizim takım" (Czech FC)? 1, 2 ya da 0 (tespit edilemedi). */
export function usSide(m: Match): TeamSide | 0 {
  const needle = US_NEEDLE.toLowerCase();
  if (m.team1.toLowerCase().includes(needle)) return 1;
  if (m.team2.toLowerCase().includes(needle)) return 2;
  return 0;
}

/** Bitmiş maç için bizim takım açısından sonuç: G / B / M / "". */
export function resultLabel(m: Match): "G" | "B" | "M" | "" {
  const side = usSide(m);
  if (!side) return "";
  const [a, b] = score(m);
  const us = side === 1 ? a : b;
  const them = side === 1 ? b : a;
  if (us > them) return "G";
  if (us < them) return "M";
  return "B";
}

export function resultClass(m: Match): "win" | "draw" | "loss" | "" {
  switch (resultLabel(m)) {
    case "G":
      return "win";
    case "M":
      return "loss";
    case "B":
      return "draw";
    default:
      return "";
  }
}

/** İstatistik tablosu tanımları (sıra + etiket + % bilgisi). */
export const STAT_DEFS: { key: StatKey; label: string; percent?: boolean }[] = [
  { key: "shots", label: "Toplam şut" },
  { key: "shotsOnTarget", label: "İsabetli şut sayısı" },
  { key: "possession", label: "Topla oynama", percent: true },
  { key: "passes", label: "Pas" },
  { key: "passAccuracy", label: "Pas isabeti", percent: true },
  { key: "fouls", label: "Faul" },
  { key: "yellow", label: "Sarı kart" },
  { key: "red", label: "Kırmızı kart" },
  { key: "offside", label: "Ofsayt" },
  { key: "corner", label: "Korner" },
];

/** Tüm değerleri sıfır olan boş istatistik nesnesi. */
export function emptyStats(): MatchStats {
  return {
    shots: [0, 0],
    shotsOnTarget: [0, 0],
    possession: [0, 0],
    passes: [0, 0],
    passAccuracy: [0, 0],
    fouls: [0, 0],
    yellow: [0, 0],
    red: [0, 0],
    offside: [0, 0],
    corner: [0, 0],
  };
}

/** Benzersiz kimlik üretir. */
export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Bugünün tarihi "YYYY-MM-DD" biçiminde. */
export function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Küçük bir HTML kaçış yardımcısı (kullanıcı/veri metinleri için). */
export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
