import "./style.css";
import { ADMIN_HASH } from "./config";
import { renderNavbar } from "./components/navbar";
import { renderHero } from "./components/hero";
import {
  renderContact,
  renderCurrentMatch,
  renderLatestNews,
  renderRecentMatches,
} from "./components/sections";
import { renderMatchesPage } from "./components/matchesPage";
import { renderNewsPage } from "./components/newsPage";
import { renderNewsDetail } from "./components/newsDetail";
import { renderEditsPage, setupEdits } from "./components/editsPage";
import { renderMatchDetail } from "./components/matchDetail";
import { renderAdminShell, setupAdmin } from "./components/admin";
import { renderChatPage, setupChat } from "./components/chat";
import { renderVoicePage, setupVoice } from "./components/voice";
import {
  addComment,
  editComment,
  init,
  removeComment,
  setChatPolling,
  setStatePolling,
  subscribe,
} from "./store";

const app = document.querySelector<HTMLDivElement>("#app")!;

function renderHome(): string {
  return /* html */ `
    ${renderHero()}
    ${renderCurrentMatch()}
    ${renderRecentMatches()}
    ${renderLatestNews()}
    ${renderContact()}
  `;
}

type Route =
  | { kind: "home" }
  | { kind: "maclar" }
  | { kind: "haberler" }
  | { kind: "editler" }
  | { kind: "sohbet" }
  | { kind: "sesli" }
  | { kind: "detail"; id: string }
  | { kind: "news-detail"; id: string }
  | { kind: "admin" };

function parseRoute(hash: string): Route {
  if (hash === ADMIN_HASH) return { kind: "admin" };
  const path = hash.replace(/^#\//, "");
  const detail = path.match(/^match\/(.+)$/);
  if (detail) return { kind: "detail", id: decodeURIComponent(detail[1]) };
  const newsDetail = path.match(/^haber\/(.+)$/);
  if (newsDetail) return { kind: "news-detail", id: decodeURIComponent(newsDetail[1]) };
  if (path === "maclar") return { kind: "maclar" };
  if (path === "haberler") return { kind: "haberler" };
  if (path === "editler") return { kind: "editler" };
  if (path === "sohbet") return { kind: "sohbet" };
  if (path === "sesli") return { kind: "sesli" };
  return { kind: "home" };
}

function navKey(r: Route): string {
  if (r.kind === "maclar") return "maclar";
  if (r.kind === "haberler" || r.kind === "news-detail") return "haberler";
  if (r.kind === "editler") return "editler";
  if (r.kind === "sohbet") return "sohbet";
  if (r.kind === "sesli") return "sohbet";
  if (r.kind === "home") return "";
  return "_";
}

function viewFor(r: Route): string {
  switch (r.kind) {
    case "maclar":
      return renderMatchesPage();
    case "haberler":
      return renderNewsPage();
    case "editler":
      return renderEditsPage();
    case "sohbet":
      return renderChatPage();
    case "sesli":
      return renderVoicePage();
    case "detail":
      return renderMatchDetail(r.id);
    case "news-detail":
      return renderNewsDetail(r.id);
    case "admin":
      return renderAdminShell();
    default:
      return renderHome();
  }
}

let revealObserver: IntersectionObserver | null = null;
function setupReveal(): void {
  revealObserver?.disconnect();
  revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          revealObserver!.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
  );
  document.querySelectorAll(".reveal").forEach((el) => revealObserver!.observe(el));
}

function setupNavbar(): void {
  const navbar = document.getElementById("navbar");
  if (!navbar) return;
  const onScroll = () => navbar.classList.toggle("scrolled", window.scrollY > 24);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // Mobil hamburger menü
  const burger = document.getElementById("navBurger");
  const links = document.getElementById("navLinks");
  if (burger && links) {
    const close = () => {
      links.classList.remove("open");
      burger.classList.remove("open");
      burger.setAttribute("aria-expanded", "false");
    };
    burger.addEventListener("click", () => {
      const open = links.classList.toggle("open");
      burger.classList.toggle("open", open);
      burger.setAttribute("aria-expanded", String(open));
    });
    // Bir bağlantıya tıklayınca menüyü kapat
    links.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a")) close();
    });
  }
}

function setupTabs(): void {
  const tabs = document.querySelectorAll<HTMLElement>(".tab");
  if (!tabs.length) return;
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      document.querySelectorAll<HTMLElement>(".tab-panel").forEach((p) => {
        p.hidden = p.dataset.panel !== name;
      });
    });
  });
}

function startCommentEdit(li: HTMLElement, newsId: string, cid: string): void {
  if (li.querySelector(".cmt-edit-box")) return;
  const textEl = li.querySelector<HTMLElement>(".cmt__text");
  const actions = li.querySelector<HTMLElement>(".cmt__actions");
  const box = document.createElement("div");
  box.className = "cmt-edit-box";
  box.innerHTML = /* html */ `
    <textarea class="cmt-edit-text" rows="3"></textarea>
    <div class="cmt-edit-btns">
      <button type="button" class="cmt-act" data-cedit="cancel">İptal</button>
      <button type="button" class="cmt-act primary" data-cedit="save">Kaydet</button>
    </div>`;
  const ta = box.querySelector<HTMLTextAreaElement>("textarea")!;
  ta.value = li.dataset.text ?? textEl?.textContent ?? "";
  textEl?.replaceWith(box);
  actions?.remove();
  ta.focus();

  box.querySelector("[data-cedit=cancel]")!.addEventListener("click", () => render());
  box.querySelector("[data-cedit=save]")!.addEventListener("click", async () => {
    const val = ta.value.trim();
    if (!val) return;
    try {
      await editComment(newsId, cid, val);
    } catch {
      alert("Yorum güncellenemedi.");
    }
  });
}

function setupComments(): void {
  const section = document.querySelector<HTMLElement>(".comments");
  if (!section) return;
  const form = section.querySelector<HTMLFormElement>(".cmt-form");
  const newsId = form?.dataset.news ?? "";

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = form.querySelector<HTMLInputElement>(".cmt-name")!.value.trim();
    const text = form.querySelector<HTMLTextAreaElement>(".cmt-text")!.value.trim();
    if (!name || !text) {
      alert("Lütfen adını ve yorumunu yaz.");
      return;
    }
    const btn = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    btn.disabled = true;
    btn.textContent = "Gönderiliyor...";
    try {
      await addComment(newsId, { name, text });
      // başarı: store değişimi → render → form sıfırlanır, yorum görünür
    } catch {
      alert("Yorum gönderilemedi, tekrar dene.");
      btn.disabled = false;
      btn.textContent = "Gönder";
    }
  });

  // Kendi yorumunu sil / düzenle
  section.addEventListener("click", async (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>(".cmt-act[data-cact]");
    if (!btn) return;
    const li = btn.closest<HTMLElement>(".cmt");
    const cid = li?.dataset.cid;
    if (!li || !cid) return;
    if (btn.dataset.cact === "del") {
      if (!confirm("Yorumun silinsin mi?")) return;
      try {
        await removeComment(newsId, cid);
      } catch {
        alert("Yorum silinemedi.");
      }
    } else if (btn.dataset.cact === "edit") {
      startCommentEdit(li, newsId, cid);
    }
  });
}

let publicUnsub: (() => void) | null = null;
let chatCleanup: (() => void) | null = null;
let adminCleanup: (() => void) | null = null;
let voiceCleanup: (() => void) | null = null;

function render(): void {
  // Önceki sayfanın aboneliklerini ve yoklamalarını kapat
  publicUnsub?.();
  publicUnsub = null;
  chatCleanup?.();
  chatCleanup = null;
  adminCleanup?.();
  adminCleanup = null;
  voiceCleanup?.();
  voiceCleanup = null;
  setStatePolling(false);
  setChatPolling(false);

  let hash = window.location.hash;
  if (!hash.startsWith("#/") && hash !== ADMIN_HASH) {
    if (app.childElementCount > 0) return;
    hash = "#/";
  }

  const route = parseRoute(hash);
  const nav = route.kind === "admin" ? "" : renderNavbar(navKey(route));
  app.innerHTML = nav + viewFor(route);

  setupNavbar();
  setupReveal();

  if (route.kind === "detail") setupTabs();
  if (route.kind === "news-detail") setupComments();
  if (route.kind === "editler") setupEdits();

  if (route.kind === "admin") {
    adminCleanup = setupAdmin();
  } else if (route.kind === "sohbet") {
    chatCleanup = setupChat();
  } else if (route.kind === "sesli") {
    voiceCleanup = setupVoice();
  } else {
    publicUnsub = subscribe(() => render());
    // Maç gösteren sayfalar canlı yenilensin (F5 gerekmesin)
    if (route.kind === "home" || route.kind === "maclar" || route.kind === "detail") {
      setStatePolling(true);
    }
  }

  if (
    route.kind === "detail" ||
    route.kind === "news-detail" ||
    route.kind === "editler" ||
    route.kind === "admin" ||
    route.kind === "sohbet" ||
    route.kind === "sesli"
  ) {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}

// Sunucudan veriyi çek, sonra ilk render
async function boot(): Promise<void> {
  try {
    await init();
  } catch (e) {
    console.error("API bağlantı hatası:", e);
  }
  render();
  window.addEventListener("hashchange", render);
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", () => boot());
} else {
  boot();
}
