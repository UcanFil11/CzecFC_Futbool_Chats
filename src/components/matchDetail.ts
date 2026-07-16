import { findMatch } from "../store";
import type { Match, MomentType } from "../types";
import { esc, formatDate, score, STAT_DEFS, usSide } from "../utils";
import { renderContact } from "./sections";

function statusLabel(m: Match): string {
  return m.phase === "live" ? "🔴 Canlı · Devam Ediyor" : "Maç Sonu";
}

/** Tek bir istatistik satırı: değerler + etiket + oransal çubuk. */
function statRow(label: string, v1: number, v2: number, percent?: boolean): string {
  const total = v1 + v2;
  const p1 = total ? Math.round((v1 / total) * 100) : 50;
  const p2 = 100 - p1;
  const fmt = (v: number) => (percent ? `%${v}` : `${v}`);
  const big1 = v1 > v2 ? "big" : "";
  const big2 = v2 > v1 ? "big" : "";
  return /* html */ `
    <div class="stat-row">
      <span class="sv left ${big1}">${fmt(v1)}</span>
      <span class="sl">${esc(label)}</span>
      <span class="sv right ${big2}">${fmt(v2)}</span>
    </div>
    <div class="stat-bar">
      <span class="b1" style="width:${p1}%"></span>
      <span class="b2" style="width:${p2}%"></span>
    </div>
  `;
}

function statsPanel(m: Match): string {
  const rows = STAT_DEFS.map((d) =>
    statRow(d.label, m.stats[d.key][0], m.stats[d.key][1], d.percent)
  ).join("");
  return `<div class="stats-table">${rows}</div>`;
}

function momentIcon(t: MomentType): string {
  switch (t) {
    case "goal":
      return "⚽";
    case "yellow":
      return "🟨";
    case "red":
      return "🟥";
    case "sub":
      return "🔁";
    case "info":
      return "ℹ️";
  }
}

/** Goller + önemli dakikalar dakikaya göre birleştirilir. */
function momentsPanel(m: Match): string {
  type Row = { minute: number; type: MomentType; team: 1 | 2 | 0; text: string };
  const rows: Row[] = [
    ...m.goals.map((g) => ({
      minute: g.minute,
      type: "goal" as MomentType,
      team: g.team as 1 | 2 | 0,
      text: g.player,
    })),
    ...m.moments.map((mo) => ({
      minute: mo.minute,
      type: mo.type,
      team: mo.team,
      text: mo.text,
    })),
  ].sort((a, b) => a.minute - b.minute);

  if (!rows.length) {
    return `<div class="resting"><p>Henüz önemli dakika eklenmedi.</p></div>`;
  }

  const items = rows
    .map((r) => {
      const sideClass = r.team === 1 ? "t1" : r.team === 2 ? "t2" : "neutral";
      return /* html */ `
        <li class="${sideClass}">
          <span class="min">${r.minute}'</span>
          <span class="icon">${momentIcon(r.type)}</span>
          <span class="who">${esc(r.text)}</span>
        </li>`;
    })
    .join("");

  return `<ul class="timeline">${items}</ul>`;
}

export function renderMatchDetail(id: string): string {
  const m = findMatch(id);

  if (!m) {
    return /* html */ `
      <main class="detail">
        <a class="detail__back" href="#/maclar">‹ Maçlara dön</a>
        <div class="detail__head">
          <h2 class="gold-text">Maç bulunamadı</h2>
          <p class="detail__comp">Aradığınız karşılaşma mevcut değil.</p>
        </div>
      </main>
    `;
  }

  const [s1, s2] = score(m);
  const us = usSide(m);
  const left = us === 1 ? "us" : "";
  const right = us === 2 ? "us" : "";

  return /* html */ `
    <main class="detail">
      <a class="detail__back" href="#/maclar">‹ Maçlara dön</a>

      <div class="detail__head">
        <div class="detail__comp">${statusLabel(m)}</div>
        <div class="detail__scoreline">
          <span class="team left ${left}">${esc(m.team1)}</span>
          <span class="score">${s1} - ${s2}</span>
          <span class="team right ${right}">${esc(m.team2)}</span>
        </div>
        <div class="detail__meta">
          <span>🗓️ ${formatDate(m.date)}</span>
          <span>⏰ ${esc(m.time)}</span>
        </div>
      </div>

      <div class="tabs" role="tablist">
        <button class="tab active" data-tab="moments">Önemli Dakikalar</button>
        <button class="tab" data-tab="stats">İstatistikler</button>
      </div>

      <div class="tab-panel" data-panel="moments">${momentsPanel(m)}</div>
      <div class="tab-panel" data-panel="stats" hidden>${statsPanel(m)}</div>
    </main>
    ${renderContact()}
  `;
}
