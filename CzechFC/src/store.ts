// Czech FC — merkezi veri deposu (store).
// Tüm veri sunucudaki API'den okunur/yazılır.
// Tarayıcıda HİÇBİR ŞEY depolanmaz (localStorage kullanılmaz).

import type {
  AppState,
  ChatView,
  EditItem,
  Goal,
  KeyMoment,
  Match,
  MatchStats,
  NewsBlock,
  NewsItem,
  Settings,
  VoiceJoinResult,
  VoicePollResult,
  VoiceRoomSummary,
} from "./types";
import { emptyStats } from "./utils";
import { CHAT_POLL_MS, STATE_POLL_MS } from "./config";

type Listener = () => void;
const listeners = new Set<Listener>();

const DEFAULT_SETTINGS: Settings = { chatEnabled: true, voiceEnabled: true };

let state: AppState = { matches: [], news: [], edits: [], settings: { ...DEFAULT_SETTINGS } };
let loaded = false;

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

// Cihaz kimliği — yorum sahipliği için (hesap sistemi yok).
// Yalnızca bu rastgele kimlik tarayıcıda tutulur; veri değil.
const CLIENT_KEY = "czechfc-client-id";
function clientId(): string {
  let id = "";
  try {
    id = localStorage.getItem(CLIENT_KEY) || "";
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(CLIENT_KEY, id);
    }
  } catch {
    /* localStorage kapalıysa kimlik boş kalır */
  }
  return id;
}

async function api<T = unknown>(
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method: opts?.method || "GET",
    headers: opts?.body !== undefined ? { "Content-Type": "application/json" } : {},
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${txt}`);
  }
  return res.json();
}

function migrate(s: Partial<AppState>): AppState {
  const matches = (s.matches ?? []).map((m) => ({
    ...m,
    goals: m.goals ?? [],
    moments: m.moments ?? [],
    stats: { ...emptyStats(), ...(m.stats ?? {}) },
  })) as Match[];
  return {
    matches,
    news: s.news ?? [],
    edits: s.edits ?? [],
    settings: { ...DEFAULT_SETTINGS, ...(s.settings ?? {}) },
  };
}

// Polling'in gereksiz yeniden çizim yapmaması için son state imzası
let stateSig = "";

async function reload(): Promise<boolean> {
  const raw = await api<AppState>(`/state?cid=${encodeURIComponent(clientId())}`);
  state = migrate(raw);
  loaded = true;
  const sig = JSON.stringify(state);
  const changed = sig !== stateSig;
  stateSig = sig;
  return changed;
}

function emit(): void {
  for (const fn of [...listeners]) fn();
}

// ---- İlk yükleme ----

export async function init(): Promise<void> {
  await reload();
}

export function isLoaded(): boolean {
  return loaded;
}

// ---- Okuma ----

export function getState(): AppState {
  return state;
}

export function getSettings(): Settings {
  return state.settings;
}

export function liveMatch(): Match | undefined {
  return [...state.matches]
    .filter((m) => m.phase === "live")
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

export function finishedMatches(): Match[] {
  return [...state.matches]
    .filter((m) => m.phase === "finished")
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function liveMatches(): Match[] {
  return [...state.matches]
    .filter((m) => m.phase === "live")
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function findMatch(id: string): Match | undefined {
  return state.matches.find((m) => m.id === id);
}

export function newsList(): NewsItem[] {
  return [...state.news].sort((a, b) => b.createdAt - a.createdAt);
}

export function findNews(id: string): NewsItem | undefined {
  return state.news.find((n) => n.id === id);
}

export function editsList(): EditItem[] {
  return [...state.edits].sort((a, b) => b.createdAt - a.createdAt);
}

export function findEdit(id: string): EditItem | undefined {
  return state.edits.find((e) => e.id === id);
}

// ---- Abonelik ----

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---- Yazma (API üzerinden) ----

export async function addMatch(input: {
  date: string;
  time: string;
  team1: string;
  team2: string;
}): Promise<Match> {
  const m = await api<Match>("/matches", { method: "POST", body: input });
  await reload();
  emit();
  return m;
}

export async function finishMatch(id: string): Promise<void> {
  await api(`/matches/${id}/finish`, { method: "POST" });
  await reload();
  emit();
}

export async function deleteMatch(id: string): Promise<void> {
  await api(`/matches/${id}`, { method: "DELETE" });
  await reload();
  emit();
}

export async function addGoal(
  matchId: string,
  g: Omit<Goal, "id">
): Promise<void> {
  await api(`/matches/${matchId}/goals`, {
    method: "POST",
    body: { team: g.team, player: g.player, minute: g.minute },
  });
  await reload();
  emit();
}

export async function removeGoal(
  matchId: string,
  goalId: string
): Promise<void> {
  await api(`/matches/${matchId}/goals/${goalId}`, { method: "DELETE" });
  await reload();
  emit();
}

export async function setStats(
  matchId: string,
  stats: MatchStats
): Promise<void> {
  await api(`/matches/${matchId}/stats`, { method: "PUT", body: stats });
  await reload();
  emit();
}

export async function addMoment(
  matchId: string,
  mo: Omit<KeyMoment, "id">
): Promise<void> {
  await api(`/matches/${matchId}/moments`, {
    method: "POST",
    body: { minute: mo.minute, type: mo.type, team: mo.team, text: mo.text },
  });
  await reload();
  emit();
}

export async function removeMoment(
  matchId: string,
  momentId: string
): Promise<void> {
  await api(`/matches/${matchId}/moments/${momentId}`, { method: "DELETE" });
  await reload();
  emit();
}

/** Base64 dataURL resmi sunucuya yükler, kayıtlı yolu döndürür (örn. "uploads/x.jpg"). */
export async function uploadImage(dataUrl: string): Promise<string> {
  const r = await api<{ src: string }>("/upload", {
    method: "POST",
    body: { data: dataUrl },
  });
  return r.src;
}

/** Yükleme ilerlemesi geri çağrısı: 0-100 arası yüzde. */
export type ProgressFn = (percent: number) => void;

/** Ham ikili medya dosyasını (video/ses) sunucuya yükler, kayıtlı yolu döndürür.
 *  Büyük olabildiği için dosya doğrudan gövdede gönderilir; XHR ile yükleme
 *  ilerlemesi (yüzde) raporlanır. */
function uploadMedia(
  path: string,
  file: File,
  fallbackType: string,
  onProgress?: ProgressFn
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/api${path}`);
    xhr.setRequestHeader("Content-Type", file.type || fallbackType);
    // Orijinal dosya adı (belge uzantısı + indirme adı için)
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name || ""));
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve((JSON.parse(xhr.responseText) as { src: string }).src);
        } catch {
          reject(new Error("Geçersiz sunucu yanıtı"));
        }
      } else {
        reject(new Error(`API ${xhr.status}: ${xhr.responseText}`));
      }
    };
    xhr.onerror = () => reject(new Error("Ağ hatası — yükleme başarısız"));
    xhr.send(file);
  });
}

/** Video dosyasını yükler, kayıtlı yolu döndürür (örn. "uploads/x.mp4"). */
export function uploadVideo(file: File, onProgress?: ProgressFn): Promise<string> {
  return uploadMedia("/upload-video", file, "video/mp4", onProgress);
}

/** Ses dosyasını yükler, kayıtlı yolu döndürür (örn. "uploads/audio/x.mp3"). */
export function uploadAudio(file: File, onProgress?: ProgressFn): Promise<string> {
  return uploadMedia("/upload-audio", file, "audio/mpeg", onProgress);
}

/** Belge/dosya yükler, kayıtlı yolu döndürür (örn. "uploads/document/x.pdf"). */
export function uploadDocument(file: File, onProgress?: ProgressFn): Promise<string> {
  return uploadMedia("/upload-document", file, "application/octet-stream", onProgress);
}

interface NewsInput {
  title: string;
  cover: string;
  date: string;
  blocks: NewsBlock[];
}

export async function addNews(input: NewsInput): Promise<void> {
  await api("/news", { method: "POST", body: input });
  await reload();
  emit();
}

export async function updateNews(id: string, input: NewsInput): Promise<void> {
  await api(`/news/${id}`, { method: "PUT", body: input });
  await reload();
  emit();
}

export async function removeNews(id: string): Promise<void> {
  await api(`/news/${id}`, { method: "DELETE" });
  await reload();
  emit();
}

interface EditInput {
  title: string;
  desc: string;
  video: string;
  date: string;
}

export async function addEdit(input: EditInput): Promise<void> {
  await api("/edits", { method: "POST", body: input });
  await reload();
  emit();
}

export async function updateEdit(id: string, input: EditInput): Promise<void> {
  await api(`/edits/${id}`, { method: "PUT", body: input });
  await reload();
  emit();
}

export async function removeEdit(id: string): Promise<void> {
  await api(`/edits/${id}`, { method: "DELETE" });
  await reload();
  emit();
}

export async function addComment(
  newsId: string,
  c: { name: string; text: string }
): Promise<void> {
  await api(`/news/${newsId}/comments`, {
    method: "POST",
    body: { ...c, clientId: clientId() },
  });
  await reload();
  emit();
}

/** Kullanıcının kendi yorumunu düzenlemesi (clientId eşleşmeli). */
export async function editComment(
  newsId: string,
  commentId: string,
  text: string
): Promise<void> {
  await api(`/news/${newsId}/comments/${commentId}`, {
    method: "PUT",
    body: { clientId: clientId(), text },
  });
  await reload();
  emit();
}

/** Yorum sil. asAdmin=true ise clientId gönderilmez (admin serbest siler). */
export async function removeComment(
  newsId: string,
  commentId: string,
  asAdmin = false
): Promise<void> {
  await api(`/news/${newsId}/comments/${commentId}`, {
    method: "DELETE",
    body: asAdmin ? {} : { clientId: clientId() },
  });
  await reload();
  emit();
}

// ---- Canlı yenileme (polling) ----
// Maç/haber verisi: belirli sayfalarda açılır; sekme arka plandayken durur.

let statePollTimer: number | null = null;

/** Maç/haber verisi için periyodik yoklamayı aç/kapat. Değişiklik olursa abonelere bildirir. */
export function setStatePolling(on: boolean): void {
  if (on) {
    if (statePollTimer !== null) return;
    statePollTimer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        if (await reload()) emit();
      } catch {
        /* geçici ağ hatası — sonraki turda dener */
      }
    }, STATE_POLL_MS);
  } else if (statePollTimer !== null) {
    clearInterval(statePollTimer);
    statePollTimer = null;
  }
}

// ---- Sohbet ----

let chatState: ChatView = {
  messages: [],
  me: { name: "", photo: "", nextNameChangeAt: 0 },
  chatEnabled: true,
  voiceEnabled: true,
};
let chatSig = "";
const chatListeners = new Set<Listener>();

export function getChat(): ChatView {
  return chatState;
}

export function subscribeChat(fn: Listener): () => void {
  chatListeners.add(fn);
  return () => chatListeners.delete(fn);
}

function emitChat(): void {
  for (const fn of [...chatListeners]) fn();
}

function chatSignature(v: ChatView): string {
  // Düzenleme/silmeyi de yakalamak için mesaj içerikleri dahil.
  // Ayarlar da dahil → admin sohbeti aç/kapatınca sayfa canlı tepki verir.
  return (
    JSON.stringify(v.messages) +
    `|${v.me.name}|${v.me.photo}|${v.me.nextNameChangeAt}|${v.chatEnabled}|${v.voiceEnabled}`
  );
}

/** Sohbeti sunucudan çeker; gerçekten değiştiyse true döner. */
export async function loadChat(): Promise<boolean> {
  const v = await api<ChatView>(`/chat?cid=${encodeURIComponent(clientId())}`);
  chatState = v;
  const sig = chatSignature(v);
  const changed = sig !== chatSig;
  chatSig = sig;
  return changed;
}

let chatPollTimer: number | null = null;

/** Sohbet için sık yoklamayı aç/kapat (yalnızca sohbet sayfasında). */
export function setChatPolling(on: boolean): void {
  if (on) {
    if (chatPollTimer !== null) return;
    chatPollTimer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        if (await loadChat()) emitChat();
      } catch {
        /* geçici ağ hatası */
      }
    }, CHAT_POLL_MS);
  } else if (chatPollTimer !== null) {
    clearInterval(chatPollTimer);
    chatPollTimer = null;
  }
}

/** Mesaj gönder (text ve/veya resim/video/ses/dosya). Önce görünen ad belirlenmiş olmalı. */
export async function sendChatMessage(input: {
  text: string;
  image?: string;
  video?: string;
  audio?: string;
  file?: string;
  fileName?: string;
}): Promise<void> {
  const v = await api<ChatView>("/chat", {
    method: "POST",
    body: {
      clientId: clientId(),
      text: input.text,
      image: input.image || "",
      video: input.video || "",
      audio: input.audio || "",
      file: input.file || "",
      fileName: input.fileName || "",
    },
  });
  chatState = v;
  chatSig = chatSignature(v);
  emitChat();
}

/** Görünen adı belirle/değiştir. Sunucu 1 saat kuralını uygular (erken denenirse hata fırlatır). */
export async function setDisplayName(name: string): Promise<void> {
  const v = await api<ChatView>("/profile", {
    method: "POST",
    body: { clientId: clientId(), name },
  });
  chatState = v;
  chatSig = chatSignature(v);
  emitChat();
}

/** Profil fotoğrafı belirle (kare kırpılmış dataURL) veya sil (null). */
export async function setProfilePhoto(dataUrl: string | null): Promise<void> {
  const v = await api<ChatView>("/profile-photo", {
    method: "POST",
    body: { clientId: clientId(), data: dataUrl || "" },
  });
  chatState = v;
  chatSig = chatSignature(v);
  emitChat();
}

/** Kendi mesajını düzenle (clientId eşleşmeli). */
export async function editChatMessage(id: string, text: string): Promise<void> {
  const v = await api<ChatView>(`/chat/${id}`, {
    method: "PUT",
    body: { clientId: clientId(), text },
  });
  chatState = v;
  chatSig = chatSignature(v);
  emitChat();
}

/** Mesaj sil. asAdmin=true ise clientId gönderilmez (admin serbest siler). */
export async function removeChatMessage(id: string, asAdmin = false): Promise<void> {
  const v = await api<ChatView>(`/chat/${id}`, {
    method: "DELETE",
    body: asAdmin ? {} : { clientId: clientId() },
  });
  chatState = v;
  chatSig = chatSignature(v);
  emitChat();
}

// ---- Ayarlar (admin) ----

/** Yazılı/sesli sohbeti aç-kapat (admin panelden). */
export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const s = await api<Settings>("/settings", { method: "PUT", body: patch });
  state = { ...state, settings: { ...DEFAULT_SETTINGS, ...s } };
  emit();
  return state.settings;
}

// ---- Sesli sohbet (WebRTC) ----
// Bu fonksiyonlar sunucudaki bellek-içi sinyalleşme API'sini çağırır.
// Ses/görüntü sunucudan geçmez; sadece SDP/ICE mesajları taşınır.

/** Cihaz kimliğini dışarıya ver (voice bileşeni clientId'i gönderir). */
export function getClientId(): string {
  return clientId();
}

/** Açık sesli odaları listele (lobi + admin). voiceEnabled=false ise sesli sohbet kapalı. */
export async function listVoiceRooms(): Promise<{ voiceEnabled: boolean; rooms: VoiceRoomSummary[] }> {
  const r = await api<{ voiceEnabled?: boolean; rooms?: VoiceRoomSummary[] }>("/voice/rooms");
  return { voiceEnabled: r.voiceEnabled !== false, rooms: r.rooms || [] };
}

/** Yeni oda kur + kurucuyu içeri al. displayName = sohbet görünen adı. */
export async function createVoiceRoom(input: {
  name: string;
  password: string;
  displayName: string;
}): Promise<VoiceJoinResult> {
  return api<VoiceJoinResult>("/voice/rooms", {
    method: "POST",
    body: {
      clientId: clientId(),
      displayName: input.displayName,
      photo: chatState.me.photo || "",
      name: input.name,
      password: input.password,
    },
  });
}

/** Var olan odaya katıl. */
export async function joinVoiceRoom(
  id: string,
  password: string,
  displayName: string
): Promise<VoiceJoinResult> {
  return api<VoiceJoinResult>(`/voice/rooms/${id}/join`, {
    method: "POST",
    body: { clientId: clientId(), displayName, photo: chatState.me.photo || "", password },
  });
}

/** Heartbeat + bekleyen sinyalleri ve güncel katılımcıları çek. */
export async function pollVoiceRoom(id: string, peerId: string): Promise<VoicePollResult> {
  return api<VoicePollResult>(`/voice/rooms/${id}/poll?peerId=${encodeURIComponent(peerId)}`);
}

/** WebRTC sinyali gönder (offer/answer/ice). */
export async function sendVoiceSignal(
  id: string,
  from: string,
  to: string,
  type: "offer" | "answer" | "ice",
  data: unknown
): Promise<void> {
  await api(`/voice/rooms/${id}/signal`, { method: "POST", body: { from, to, type, data } });
}

/** Kendi durumunu bildir (mikrofon/sağır/ekran paylaşımı). */
export async function setVoiceRoomState(
  id: string,
  peerId: string,
  patch: { muted?: boolean; deafened?: boolean; sharing?: boolean }
): Promise<void> {
  await api(`/voice/rooms/${id}/state`, { method: "POST", body: { peerId, ...patch } });
}

/** Odadan ayrıl. close=true ve host ise oda tamamen kapanır. */
export async function leaveVoiceRoom(id: string, peerId: string, close = false): Promise<void> {
  await api(`/voice/rooms/${id}/leave`, { method: "POST", body: { peerId, close } });
}

/** Admin: odayı kapat. */
export async function closeVoiceRoom(id: string): Promise<void> {
  await api(`/voice/rooms/${id}`, { method: "DELETE" });
}
