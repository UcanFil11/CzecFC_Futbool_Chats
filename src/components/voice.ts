// Czech FC — Sesli sohbet sayfası (#/sesli)
// Discord tarzı: şifreli odalar, katılımcı kartları, mikrofon/sağırlaştırma,
// ekran paylaşımı. Ses/görüntü doğrudan eşler arası (WebRTC) akar; sunucu yalnızca
// SDP/ICE sinyallerini taşır (bkz. store.ts voice fonksiyonları).

import {
  createVoiceRoom,
  getChat,
  joinVoiceRoom,
  leaveVoiceRoom,
  listVoiceRooms,
  loadChat,
  pollVoiceRoom,
  sendVoiceSignal,
  setDisplayName,
  setVoiceRoomState,
} from "../store";
import type { VoicePeer, VoiceRoomSummary, VoiceSignal } from "../types";
import { esc } from "../utils";
import { asset } from "../assets";

// Sinyal poll aralığı (oda içindeyken). Bağlanma hızı için sık.
const SIGNAL_POLL_MS = 1000;
// Lobi oda listesi yenileme aralığı.
const LOBBY_POLL_MS = 3000;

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

/** Ad baş harfi (avatar için). */
function initial(name: string): string {
  const t = name.trim();
  return t ? t[0].toUpperCase() : "?";
}

// ---- Oda-içi oturum durumu (aynı anda tek oda) ----

interface RemotePeer {
  peerId: string;
  name: string;
  photo: string;
  muted: boolean;
  sharing: boolean;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  audioEl?: HTMLAudioElement;
  screenSenders: RTCRtpSender[]; // benim ona gönderdiğim ekran track'lerinin göndericileri
  screenStream?: MediaStream; // ondan gelen ekran akışı (izlenmeye başlayınca akar)
  screenTransceiver?: RTCRtpTransceiver; // gelen ekran video kanalı (yön: inactive/recvonly)
}

interface Session {
  roomId: string;
  roomName: string;
  peerId: string;
  isHost: boolean;
  displayName: string;
  iceServers: RTCIceServer[];
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  peers: Map<string, RemotePeer>;
  pollTimer: number | null;
  alive: boolean;
  announced: Set<string>; // melodi için: duyurulmuş (giren) eş kimlikleri
}

let session: Session | null = null;

// Lobi durumu
let lobbyTimer: number | null = null;

// Sayfanın kök elemanı
function root(): HTMLElement | null {
  return document.getElementById("voiceRoot");
}

// ============================================================
//  Sayfa iskeleti
// ============================================================

export function renderVoicePage(): string {
  return /* html */ `
    <main class="voice-page">
      <div id="voiceRoot" class="voice-root"></div>
    </main>`;
}

// ============================================================
//  LOBİ
// ============================================================

function renderLobby(): void {
  const r = root();
  if (!r) return;
  r.innerHTML = /* html */ `
    <div class="voice-head">
      <a class="voice-back" href="#/sohbet">← Sohbet</a>
      <h1>Sesli Sohbet</h1>
      <p>Bir odaya katıl ya da yeni bir oda başlat.</p>
    </div>
    <button type="button" class="voice-start" id="voiceStart">🎙️ Sesli Sohbet Başlat</button>
    <div class="voice-rooms" id="voiceRooms">
      <div class="voice-empty">Yükleniyor…</div>
    </div>`;

  document.getElementById("voiceStart")?.addEventListener("click", onStartClick);
  const list = document.getElementById("voiceRooms");
  list?.addEventListener("click", (e) => {
    const strip = (e.target as HTMLElement).closest<HTMLElement>(".voice-room");
    if (strip?.dataset.id) onRoomClick(strip.dataset.id, strip.dataset.locked === "1");
  });

  refreshRooms();
  stopLobbyPoll();
  lobbyTimer = window.setInterval(refreshRooms, LOBBY_POLL_MS);
}

function stopLobbyPoll(): void {
  if (lobbyTimer !== null) {
    clearInterval(lobbyTimer);
    lobbyTimer = null;
  }
}

function roomStripHTML(room: VoiceRoomSummary): string {
  const names = room.participants.length ? room.participants.map(esc).join(", ") : "boş oda";
  return /* html */ `
    <div class="voice-room" data-id="${room.id}" data-locked="${room.hasPassword ? "1" : "0"}">
      <div class="voice-room__main">
        <div class="voice-room__name">${room.hasPassword ? "🔒 " : ""}${esc(room.name)}</div>
        <div class="voice-room__people">${names}</div>
      </div>
      <div class="voice-room__side">
        <span class="voice-room__count">👤 ${room.count}</span>
        ${room.sharingCount ? `<span class="voice-room__share">🖥️ ${room.sharingCount}</span>` : ""}
        <span class="voice-room__join">Katıl →</span>
      </div>
    </div>`;
}

async function refreshRooms(): Promise<void> {
  const list = document.getElementById("voiceRooms");
  const startBtn = document.getElementById("voiceStart") as HTMLButtonElement | null;
  if (!list) return;
  try {
    const { voiceEnabled, rooms } = await listVoiceRooms();
    if (!voiceEnabled) {
      if (startBtn) startBtn.hidden = true;
      list.innerHTML = `<div class="voice-disabled">🚫 Sesli sohbet devre dışı bırakıldı.</div>`;
      return;
    }
    if (startBtn) startBtn.hidden = false;
    list.innerHTML = rooms.length
      ? rooms.map(roomStripHTML).join("")
      : `<div class="voice-empty">Henüz açık oda yok — ilk odayı sen başlat! 🎙️</div>`;
  } catch {
    list.innerHTML = `<div class="voice-empty">Odalar yüklenemedi.</div>`;
  }
}

/** Görünen ad yoksa ad iste; ad döndürür (iptal edilirse ""). */
async function ensureName(): Promise<string> {
  let name = getChat().me.name;
  if (name) return name;
  try {
    await loadChat();
    name = getChat().me.name;
  } catch {
    /* yoksay */
  }
  if (name) return name;
  return promptName();
}

/** Basit ad belirleme penceresi (sohbet ile aynı görünen adı kullanır). */
function promptName(): Promise<string> {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "chat-name-overlay";
    ov.innerHTML = /* html */ `
      <div class="chat-name-card">
        <h3>Görünen adını seç</h3>
        <p>Sesli sohbette bu ad görünecek (sohbetle aynı).</p>
        <input class="chat-name-input" maxlength="20" placeholder="Görünen ad" />
        <div class="chat-name-err" hidden></div>
        <div class="chat-name-actions">
          <button type="button" class="btn-ghost" data-na="cancel">İptal</button>
          <button type="button" class="btn-primary" data-na="save">Kaydet</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const input = ov.querySelector(".chat-name-input") as HTMLInputElement;
    const err = ov.querySelector(".chat-name-err") as HTMLElement;
    const saveBtn = ov.querySelector('[data-na="save"]') as HTMLButtonElement;
    input.focus();
    const close = (val: string) => {
      ov.remove();
      resolve(val);
    };
    const save = async () => {
      const v = input.value.trim();
      if (v.length < 2) {
        err.textContent = "İsim en az 2 karakter olmalı.";
        err.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await setDisplayName(v);
        close(getChat().me.name);
      } catch (e) {
        err.textContent = apiErr(e);
        err.hidden = false;
        saveBtn.disabled = false;
      }
    };
    saveBtn.addEventListener("click", save);
    ov.querySelector('[data-na="cancel"]')?.addEventListener("click", () => close(""));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        save();
      }
    });
    ov.addEventListener("click", (e) => {
      if (e.target === ov) close("");
    });
  });
}

/** "Sesli Sohbet Başlat" → ad + oda adı + şifre iste, oda kur, içeri gir. */
async function onStartClick(): Promise<void> {
  const name = await ensureName();
  if (!name) return;
  openCreateModal(name);
}

function openCreateModal(displayName: string): void {
  const ov = document.createElement("div");
  ov.className = "chat-name-overlay";
  ov.innerHTML = /* html */ `
    <div class="chat-name-card">
      <h3>Sesli sohbet başlat</h3>
      <p>Oda adı ve katılım şifresi belirle.</p>
      <input class="chat-name-input" id="vcRoomName" maxlength="40" placeholder="Oda adı (örn. Maç Sonrası)" />
      <input class="chat-name-input" id="vcRoomPass" maxlength="40" placeholder="Şifre (katılanlar bunu girecek)" />
      <div class="chat-name-err" hidden></div>
      <div class="chat-name-actions">
        <button type="button" class="btn-ghost" data-vc="cancel">İptal</button>
        <button type="button" class="btn-primary" data-vc="create">Başlat</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const nameInp = ov.querySelector("#vcRoomName") as HTMLInputElement;
  const passInp = ov.querySelector("#vcRoomPass") as HTMLInputElement;
  const err = ov.querySelector(".chat-name-err") as HTMLElement;
  const createBtn = ov.querySelector('[data-vc="create"]') as HTMLButtonElement;
  nameInp.focus();
  const close = () => ov.remove();
  const create = async () => {
    const roomName = nameInp.value.trim();
    const password = passInp.value.trim();
    if (roomName.length < 2) {
      err.textContent = "Oda adı en az 2 karakter olmalı.";
      err.hidden = false;
      return;
    }
    if (!password) {
      err.textContent = "Bir katılım şifresi belirle.";
      err.hidden = false;
      return;
    }
    createBtn.disabled = true;
    try {
      const res = await createVoiceRoom({ name: roomName, password, displayName });
      close();
      await enterCall(res.room.id, res.room.name, res.peerId, true, res.iceServers, res.peers, displayName);
    } catch (e) {
      err.textContent = apiErr(e);
      err.hidden = false;
      createBtn.disabled = false;
    }
  };
  createBtn.addEventListener("click", create);
  ov.querySelector('[data-vc="cancel"]')?.addEventListener("click", close);
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
}

/** Bir odaya tıklanınca: (şifreliyse) şifre iste, katıl. */
async function onRoomClick(roomId: string, locked: boolean): Promise<void> {
  const name = await ensureName();
  if (!name) return;
  if (!locked) {
    try {
      await doJoin(roomId, "", name);
    } catch (e) {
      alert(apiErr(e));
    }
    return;
  }
  openJoinModal(roomId, name);
}

function openJoinModal(roomId: string, displayName: string): void {
  const ov = document.createElement("div");
  ov.className = "chat-name-overlay";
  ov.innerHTML = /* html */ `
    <div class="chat-name-card">
      <h3>Odaya katıl</h3>
      <p>Bu oda şifreli. Katılım şifresini gir.</p>
      <input class="chat-name-input" id="vcJoinPass" type="password" maxlength="40" placeholder="Şifre" />
      <div class="chat-name-err" hidden></div>
      <div class="chat-name-actions">
        <button type="button" class="btn-ghost" data-vc="cancel">İptal</button>
        <button type="button" class="btn-primary" data-vc="join">Katıl</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const passInp = ov.querySelector("#vcJoinPass") as HTMLInputElement;
  const err = ov.querySelector(".chat-name-err") as HTMLElement;
  const joinBtn = ov.querySelector('[data-vc="join"]') as HTMLButtonElement;
  passInp.focus();
  const close = () => ov.remove();
  const join = async () => {
    joinBtn.disabled = true;
    err.hidden = true;
    try {
      await doJoin(roomId, passInp.value, displayName);
      close();
    } catch (e) {
      err.textContent = apiErr(e);
      err.hidden = false;
      joinBtn.disabled = false;
    }
  };
  joinBtn.addEventListener("click", join);
  ov.querySelector('[data-vc="cancel"]')?.addEventListener("click", close);
  passInp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      join();
    }
  });
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
}

async function doJoin(roomId: string, password: string, displayName: string): Promise<void> {
  const res = await joinVoiceRoom(roomId, password, displayName);
  await enterCall(res.room.id, res.room.name, res.peerId, !!res.isHost, res.iceServers, res.peers, displayName);
}

// ============================================================
//  ODA İÇİ (WebRTC mesh)
// ============================================================

async function enterCall(
  roomId: string,
  roomName: string,
  peerId: string,
  isHost: boolean,
  iceServers: RTCIceServer[],
  initialPeers: VoicePeer[],
  displayName: string
): Promise<void> {
  stopLobbyPoll();

  // Mikrofon iste
  let localStream: MediaStream;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch {
    alert("Mikrofona erişilemedi. Tarayıcı iznini kontrol et (ve HTTPS gerektiğini unutma).");
    await leaveVoiceRoom(roomId, peerId).catch(() => {});
    renderLobby();
    return;
  }

  session = {
    roomId,
    roomName,
    peerId,
    isHost,
    displayName,
    iceServers,
    localStream,
    screenStream: null,
    muted: false,
    deafened: false,
    sharing: false,
    peers: new Map(),
    pollTimer: null,
    alive: true,
    // Girişte var olanlar "duyurulmuş" sayılır → onlar için giriş melodisi çalmaz
    announced: new Set(initialPeers.map((p) => p.peerId)),
  };

  renderCall();
  registerSpeaking(session.peerId, localStream); // kendi konuşma halkam

  // Var olan katılımcılara bağlan
  for (const p of initialPeers) createPeer(p);

  // Sinyal döngüsü
  session.pollTimer = window.setInterval(pollLoop, SIGNAL_POLL_MS);
}

function iceConfig(): RTCConfiguration {
  return {
    iceServers: session?.iceServers?.length ? session.iceServers : [{ urls: "stun:stun.l.google.com:19302" }],
  };
}

/** Bir uzak eş için RTCPeerConnection kur (perfect negotiation). */
function createPeer(info: VoicePeer): RemotePeer | null {
  if (!session) return null;
  const existing = session.peers.get(info.peerId);
  if (existing) return existing;

  const pc = new RTCPeerConnection(iceConfig());
  const rp: RemotePeer = {
    peerId: info.peerId,
    name: info.name,
    photo: info.photo || "",
    muted: info.muted,
    sharing: info.sharing,
    pc,
    polite: session.peerId < info.peerId, // deterministik: bir taraf kibar, diğeri değil
    makingOffer: false,
    ignoreOffer: false,
    screenSenders: [],
  };
  session.peers.set(info.peerId, rp);

  // Perfect negotiation
  pc.onnegotiationneeded = async () => {
    try {
      rp.makingOffer = true;
      await pc.setLocalDescription();
      signal(rp.peerId, "offer", pc.localDescription);
    } catch {
      /* yoksay */
    } finally {
      rp.makingOffer = false;
    }
  };
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) signal(rp.peerId, "ice", candidate);
  };
  pc.ontrack = (ev) => {
    if (ev.track.kind === "audio") {
      attachRemoteAudio(rp, ev.streams[0] || new MediaStream([ev.track]));
    } else {
      // Ekran paylaşımı (video) — akış hemen İNDİRİLMEZ; kart placeholder olarak
      // gösterilir, kullanıcı izlemek isteyince (karta tıklayınca) indirme başlar.
      rp.screenStream = ev.streams[0] || new MediaStream([ev.track]);
      rp.screenTransceiver = ev.transceiver;
      setScreenReceiving(rp, false); // varsayılan: kapalı (bant tasarrufu)
      upsertScreenCard(rp.peerId, rp.name);
      ev.track.addEventListener("ended", () => removeScreenCard(rp.peerId));
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") {
      try {
        pc.restartIce();
      } catch {
        /* yoksay */
      }
    }
  };

  // Yerel ses track'ini ekle (→ negotiationneeded tetikler)
  for (const t of session.localStream!.getAudioTracks()) pc.addTrack(t, session.localStream!);
  // Zaten ekran paylaşıyorsam yeni eşe de gönder
  if (session.sharing && session.screenStream) {
    for (const t of session.screenStream.getTracks())
      rp.screenSenders.push(pc.addTrack(t, session.screenStream));
  }

  upsertParticipantCard(rp.peerId, rp.name, rp.photo, rp.muted, false);
  return rp;
}

function signal(to: string, type: "offer" | "answer" | "ice", data: unknown): void {
  if (!session) return;
  sendVoiceSignal(session.roomId, session.peerId, to, type, data).catch(() => {});
}

/** Uzak sesi gizli <audio> ile çal. */
function attachRemoteAudio(rp: RemotePeer, stream: MediaStream): void {
  if (!rp.audioEl) {
    const a = document.createElement("audio");
    a.autoplay = true;
    a.muted = session?.deafened || false;
    document.getElementById("vcAudios")?.appendChild(a);
    rp.audioEl = a;
  }
  rp.audioEl.srcObject = stream;
  rp.audioEl.play?.().catch(() => {});
  registerSpeaking(rp.peerId, stream);
}

// ---- Konuşma göstergesi (kartın etrafında yeşil halka) ----

let audioCtx: AudioContext | null = null;
let speakingRAF = 0;
const analysers = new Map<string, { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }>();

function registerSpeaking(peerId: string, stream: MediaStream): void {
  try {
    if (!stream.getAudioTracks().length) return;
    if (!audioCtx) audioCtx = new AudioContext();
    audioCtx.resume?.().catch(() => {});
    const src = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    analysers.set(peerId, { analyser, data });
    if (!speakingRAF) speakingLoop();
  } catch {
    /* yoksay — ses analizi başarısızsa halka olmaz, önemli değil */
  }
}

function unregisterSpeaking(peerId: string): void {
  analysers.delete(peerId);
}

function speakingLoop(): void {
  speakingRAF = requestAnimationFrame(speakingLoop);
  for (const [pid, a] of analysers) {
    a.analyser.getByteTimeDomainData(a.data);
    let sum = 0;
    for (let i = 0; i < a.data.length; i++) {
      const v = (a.data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / a.data.length);
    const card = document.querySelector(`.vc-card[data-peer="${cssEsc(pid)}"]`);
    if (card) card.classList.toggle("speaking", rms > 0.045);
  }
}

function stopSpeaking(): void {
  if (speakingRAF) cancelAnimationFrame(speakingRAF);
  speakingRAF = 0;
  analysers.clear();
  audioCtx?.close?.().catch(() => {});
  audioCtx = null;
}

// ---- Giriş/çıkış melodileri ----
// Giriş: yükselen üç nota (C-E-G). Çıkış: alçalan üç nota (G-E-C).
// Böylece tınıdan birinin girdiğini mi çıktığını mı anlarız.

function ensureAudioCtx(): AudioContext | null {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    audioCtx.resume?.().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

function playTones(freqs: number[]): void {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const step = 0.13;
  const t = ctx.currentTime;
  freqs.forEach((f, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    const t0 = t + i * step;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + step);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + step + 0.02);
  });
}

function playJoin(): void {
  playTones([523.25, 659.25, 783.99]); // yükselen
}
function playLeave(): void {
  playTones([783.99, 659.25, 523.25]); // alçalan
}

/** Sunucunun katılımcı listesine göre giren/çıkan için melodi çalar. */
function announceMelodies(peers: VoicePeer[]): void {
  if (!session) return;
  const now = new Set(peers.map((p) => p.peerId));
  for (const id of now) if (!session.announced.has(id)) playJoin();
  for (const id of session.announced) if (!now.has(id)) playLeave();
  session.announced = now;
}

async function handleSignal(sig: VoiceSignal): Promise<void> {
  if (!session) return;
  let rp = session.peers.get(sig.from);
  // Tanımadığım eşten sinyal → önce bağlantıyı kur (o bana teklif ediyor)
  if (!rp)
    rp = createPeer({ peerId: sig.from, name: "…", muted: false, deafened: false, sharing: false }) || undefined;
  if (!rp) return;
  const pc = rp.pc;

  try {
    if (sig.type === "ice") {
      try {
        await pc.addIceCandidate(sig.data as RTCIceCandidateInit);
      } catch {
        if (!rp.ignoreOffer) throw new Error("ice");
      }
      return;
    }
    const desc = sig.data as RTCSessionDescriptionInit;
    const offerCollision = desc.type === "offer" && (rp.makingOffer || pc.signalingState !== "stable");
    rp.ignoreOffer = !rp.polite && offerCollision;
    if (rp.ignoreOffer) return;
    await pc.setRemoteDescription(desc);
    if (desc.type === "offer") {
      await pc.setLocalDescription();
      signal(rp.peerId, "answer", pc.localDescription);
    }
  } catch {
    /* yoksay — bir sonraki turda düzelir */
  }
}

async function pollLoop(): Promise<void> {
  if (!session || !session.alive) return;
  let res;
  try {
    res = await pollVoiceRoom(session.roomId, session.peerId);
  } catch {
    return; // geçici ağ hatası
  }
  if (!session) return;
  if (res.closed) {
    const reason =
      res.reason === "voiceDisabled"
        ? "Sesli sohbet yönetici tarafından kapatıldı."
        : res.reason === "removed"
          ? "Bağlantın koptu."
          : "Oda kapandı.";
    teardownCall();
    renderLobby();
    const r = root();
    if (r) {
      const note = document.createElement("div");
      note.className = "voice-disabled";
      note.textContent = "ℹ️ " + reason;
      r.prepend(note);
      setTimeout(() => note.remove(), 6000);
    }
    return;
  }

  if (typeof res.isHost === "boolean") session.isHost = res.isHost;

  // Sinyalleri işle
  for (const sig of res.signals || []) await handleSignal(sig);

  // Giren/çıkan için melodi (server listesine göre)
  announceMelodies(res.peers || []);

  // Katılımcıları uzlaştır
  reconcilePeers(res.peers || []);
}

function reconcilePeers(peers: VoicePeer[]): void {
  if (!session) return;
  const seen = new Set(peers.map((p) => p.peerId));

  // Ayrılanları temizle
  for (const [pid, rp] of [...session.peers.entries()]) {
    if (!seen.has(pid)) removePeer(pid, rp);
  }

  // Yeni gelenleri ekle / mevcutları güncelle
  for (const p of peers) {
    const rp = session.peers.get(p.peerId);
    if (!rp) {
      createPeer(p);
    } else {
      rp.name = p.name;
      rp.muted = p.muted;
      rp.photo = p.photo || "";
      upsertParticipantCard(p.peerId, p.name, rp.photo, p.muted, false);
      if (!p.sharing && rp.sharing) removeScreenCard(p.peerId);
      rp.sharing = p.sharing;
    }
  }
}

function removePeer(pid: string, rp: RemotePeer): void {
  try {
    rp.pc.close();
  } catch {
    /* yoksay */
  }
  rp.audioEl?.remove();
  unregisterSpeaking(pid);
  removeScreenCard(pid);
  document.querySelector(`.vc-card[data-peer="${cssEsc(pid)}"]`)?.remove();
  session?.peers.delete(pid);
}

function cssEsc(s: string): string {
  return s.replace(/["\\]/g, "\\$&");
}

// ---- Oda-içi arayüz ----

function renderCall(): void {
  const r = root();
  if (!session || !r) return;
  r.innerHTML = /* html */ `
    <div class="vc">
      <div class="vc-topbar">
        <a class="voice-back" id="vcLeaveTop" href="#/sohbet">← Ayrıl</a>
        <div class="vc-title">🔊 ${esc(session.roomName)}</div>
      </div>
      <div class="vc-stage" id="vcStage">
        <div class="vc-cards" id="vcCards"></div>
        <div class="vc-screens" id="vcScreens"></div>
      </div>
      <div class="vc-bar">
        <button type="button" class="vc-btn" id="vcMic" title="Mikrofon">🎤<span>Sustur</span></button>
        <button type="button" class="vc-btn" id="vcDeaf" title="Sağırlaştır">🔊<span>Sağırlaştır</span></button>
        <button type="button" class="vc-btn" id="vcShare" title="Ekran paylaş">🖥️<span>Ekran Paylaş</span></button>
        <button type="button" class="vc-btn vc-btn--leave" id="vcLeave" title="Ayrıl">📞<span>Ayrıl</span></button>
      </div>
      <div id="vcAudios" hidden></div>
    </div>`;

  // Kendi kartım
  upsertParticipantCard(session.peerId, session.displayName + " (sen)", getChat().me.photo || "", session.muted, true);

  document.getElementById("vcMic")?.addEventListener("click", toggleMic);
  document.getElementById("vcDeaf")?.addEventListener("click", toggleDeafen);
  document.getElementById("vcShare")?.addEventListener("click", toggleShare);
  const leave = (e: Event) => {
    e.preventDefault();
    onLeaveClick();
  };
  document.getElementById("vcLeave")?.addEventListener("click", leave);
  document.getElementById("vcLeaveTop")?.addEventListener("click", leave);

  // Ekran kutusuna tıkla → izlemeyi başlat (indirme aç) + büyük görünüm
  document.getElementById("vcScreens")?.addEventListener("click", (e) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>(".vc-screen");
    if (card?.dataset.peer) openScreenViewer(card.dataset.peer);
  });
}

function upsertParticipantCard(
  peerId: string,
  name: string,
  photo: string,
  muted: boolean,
  isSelf: boolean
): void {
  const wrap = document.getElementById("vcCards");
  if (!wrap) return;
  let card = wrap.querySelector<HTMLElement>(`.vc-card[data-peer="${cssEsc(peerId)}"]`);
  if (!card) {
    card = document.createElement("div");
    card.className = "vc-card";
    card.dataset.peer = peerId;
    card.innerHTML = /* html */ `
      <div class="vc-card__av"></div>
      <div class="vc-card__name"></div>
      <div class="vc-card__mic" hidden>🔇</div>`;
    wrap.appendChild(card);
  }
  const nameEl = card.querySelector(".vc-card__name") as HTMLElement;
  nameEl.textContent = name;
  const av = card.querySelector(".vc-card__av") as HTMLElement;
  av.innerHTML = photo ? `<img src="${asset(photo)}" alt="" />` : esc(initial(name));
  av.classList.toggle("has-img", !!photo);
  card.classList.toggle("is-self", isSelf);
  const mic = card.querySelector<HTMLElement>(".vc-card__mic");
  if (mic) mic.hidden = !muted;
  card.classList.toggle("is-muted", muted);
}

/** Ekran kartı = placeholder kutu (video akıtmaz). Tıklayınca izleme başlar. */
function upsertScreenCard(peerId: string, name: string): void {
  const wrap = document.getElementById("vcScreens");
  if (!wrap) return;
  let card = wrap.querySelector<HTMLElement>(`.vc-screen[data-peer="${cssEsc(peerId)}"]`);
  if (!card) {
    card = document.createElement("div");
    card.className = "vc-screen";
    card.dataset.peer = peerId;
    card.innerHTML = /* html */ `
      <div class="vc-screen__ph">
        <span class="vc-screen__ic">🖥️</span>
        <span class="vc-screen__label"></span>
        <span class="vc-screen__hint">İzlemek için tıkla</span>
      </div>`;
    wrap.appendChild(card);
  }
  card.dataset.name = name;
  (card.querySelector(".vc-screen__label") as HTMLElement).textContent = `${name} ekran paylaşıyor`;
}

function removeScreenCard(peerId: string): void {
  if (fsPeer === peerId) closeFullscreen();
  document.querySelector(`.vc-screen[data-peer="${cssEsc(peerId)}"]`)?.remove();
  const rp = session?.peers.get(peerId);
  if (rp) {
    rp.screenStream = undefined;
    rp.screenTransceiver = undefined;
  }
}

/** Uzak ekranın indirilmesini aç/kapat (transceiver yönü) → bant tasarrufu. */
function setScreenReceiving(rp: RemotePeer, on: boolean): void {
  if (!rp.screenTransceiver) return;
  try {
    rp.screenTransceiver.direction = on ? "recvonly" : "inactive";
  } catch {
    /* yoksay */
  }
}

function markWatching(peerId: string, on: boolean): void {
  document.querySelector(`.vc-screen[data-peer="${cssEsc(peerId)}"]`)?.classList.toggle("watching", on);
}

/** Ekran kutusuna tıklayınca: izlemeyi başlat (indirmeyi aç) ve büyük görünüm aç. */
function openScreenViewer(peerId: string): void {
  if (!session) return;
  const name =
    document.querySelector(`.vc-screen[data-peer="${cssEsc(peerId)}"]`)?.getAttribute("data-name") || "Ekran";
  if (peerId === session.peerId) {
    // Kendi paylaştığım ekran (yerel, bant harcamaz)
    openFullscreen(session.screenStream, name, undefined, peerId);
    return;
  }
  const rp = session.peers.get(peerId);
  if (!rp || !rp.screenStream) return;
  setScreenReceiving(rp, true); // izlemeye başla → indirme açılır
  markWatching(peerId, true);
  openFullscreen(
    rp.screenStream,
    name,
    () => {
      setScreenReceiving(rp, false); // izleme bitti → indirme durur (tasarruf)
      markWatching(peerId, false);
    },
    peerId
  );
}

// Açık büyük ekran görünümü (aynı anda tek tane)
let fsClose: (() => void) | null = null;
let fsPeer: string | null = null;

function closeFullscreen(): void {
  fsClose?.();
}

function openFullscreen(
  stream: MediaStream | null,
  name: string,
  onClose?: () => void,
  peerId?: string
): void {
  if (!stream) return;
  closeFullscreen(); // öncekini kapat
  const ov = document.createElement("div");
  ov.className = "vc-fs";
  ov.innerHTML = /* html */ `
    <div class="vc-fs__bar">
      <span>🖥️ ${esc(name)}</span>
      <div>
        <button type="button" class="vc-fs__btn" data-fs="full" title="Tam ekran">⛶</button>
        <button type="button" class="vc-fs__btn" data-fs="close" title="Kapat">✕</button>
      </div>
    </div>
    <video autoplay playsinline></video>`;
  document.body.appendChild(ov);
  const vid = ov.querySelector("video") as HTMLVideoElement;
  vid.srcObject = stream;
  vid.play?.().catch(() => {});
  const close = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    ov.remove();
    fsClose = null;
    fsPeer = null;
    onClose?.();
  };
  fsClose = close;
  fsPeer = peerId ?? null;
  ov.querySelector('[data-fs="close"]')?.addEventListener("click", close);
  ov.querySelector('[data-fs="full"]')?.addEventListener("click", () => {
    ov.requestFullscreen?.().catch(() => {});
  });
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
}

// ---- Kontroller ----

function toggleMic(): void {
  if (!session) return;
  session.muted = !session.muted;
  for (const t of session.localStream?.getAudioTracks() || []) t.enabled = !session.muted;
  const btn = document.getElementById("vcMic");
  if (btn) {
    btn.classList.toggle("is-off", session.muted);
    (btn.querySelector("span") as HTMLElement).textContent = session.muted ? "Aç" : "Sustur";
    btn.firstChild!.textContent = session.muted ? "🔇" : "🎤";
  }
  upsertParticipantCard(session.peerId, session.displayName + " (sen)", getChat().me.photo || "", session.muted, true);
  setVoiceRoomState(session.roomId, session.peerId, { muted: session.muted }).catch(() => {});
}

function toggleDeafen(): void {
  if (!session) return;
  session.deafened = !session.deafened;
  // Tüm uzak sesleri sustur/aç
  for (const rp of session.peers.values()) if (rp.audioEl) rp.audioEl.muted = session.deafened;
  const btn = document.getElementById("vcDeaf");
  if (btn) {
    btn.classList.toggle("is-off", session.deafened);
    btn.firstChild!.textContent = session.deafened ? "🔇" : "🔊";
  }
  // Discord gibi: sağırlaştırınca mikrofon da kapanır
  if (session.deafened && !session.muted) toggleMic();
  setVoiceRoomState(session.roomId, session.peerId, { deafened: session.deafened }).catch(() => {});
}

async function toggleShare(): Promise<void> {
  if (!session) return;
  if (session.sharing) {
    stopShare();
    return;
  }
  let stream: MediaStream;
  try {
    // Tarayıcının KENDİ "Pencere / Sekme / Tüm Ekran" seçicisi açılır
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } catch {
    return; // kullanıcı iptal etti
  }
  session.screenStream = stream;
  session.sharing = true;
  // Her eşe ekran track'lerini gönder → renegotiation
  for (const rp of session.peers.values()) {
    for (const t of stream.getTracks()) rp.screenSenders.push(rp.pc.addTrack(t, stream));
  }
  // Kendi paylaşımım (placeholder kutu; tıklayınca yerel önizleme açılır)
  upsertScreenCard(session.peerId, "Senin ekranın");
  // Kullanıcı tarayıcıdan "paylaşımı durdur" derse
  stream.getVideoTracks()[0]?.addEventListener("ended", stopShare);
  updateShareBtn();
  setVoiceRoomState(session.roomId, session.peerId, { sharing: true }).catch(() => {});
}

function stopShare(): void {
  if (!session || !session.sharing) return;
  session.sharing = false;
  for (const rp of session.peers.values()) {
    for (const s of rp.screenSenders) {
      try {
        rp.pc.removeTrack(s);
      } catch {
        /* yoksay */
      }
    }
    rp.screenSenders = [];
  }
  for (const t of session.screenStream?.getTracks() || []) t.stop();
  session.screenStream = null;
  removeScreenCard(session.peerId);
  updateShareBtn();
  setVoiceRoomState(session.roomId, session.peerId, { sharing: false }).catch(() => {});
}

function updateShareBtn(): void {
  const btn = document.getElementById("vcShare");
  if (!btn || !session) return;
  btn.classList.toggle("is-on", session.sharing);
  (btn.querySelector("span") as HTMLElement).textContent = session.sharing ? "Durdur" : "Ekran Paylaş";
}

function onLeaveClick(): void {
  if (!session) {
    renderLobby();
    return;
  }
  // Host ise: odayı kapat / açık bırak seçeneği
  if (session.isHost) {
    openLeaveHostModal();
  } else {
    leaveAndBack(false);
  }
}

function openLeaveHostModal(): void {
  const ov = document.createElement("div");
  ov.className = "chat-name-overlay";
  ov.innerHTML = /* html */ `
    <div class="chat-name-card">
      <h3>Odadan ayrıl</h3>
      <p>Sen bu odanın kurucususun. Ayrılırken ne yapmak istersin?</p>
      <div class="chat-name-actions vc-leave-actions">
        <button type="button" class="btn-ghost" data-lv="cancel">Vazgeç</button>
        <button type="button" class="btn-ghost" data-lv="leave">Sadece çık (oda açık kalsın)</button>
        <button type="button" class="btn-primary" data-lv="close">Odayı kapat</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.querySelector('[data-lv="cancel"]')?.addEventListener("click", close);
  ov.querySelector('[data-lv="leave"]')?.addEventListener("click", () => {
    close();
    leaveAndBack(false);
  });
  ov.querySelector('[data-lv="close"]')?.addEventListener("click", () => {
    close();
    leaveAndBack(true);
  });
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
}

function leaveAndBack(close: boolean): void {
  if (session) {
    leaveVoiceRoom(session.roomId, session.peerId, close).catch(() => {});
  }
  teardownCall();
  renderLobby();
}

/** WebRTC bağlantılarını ve medya akışlarını kapat (sunucuya haber vermez). */
function teardownCall(): void {
  if (!session) return;
  session.alive = false;
  if (session.pollTimer !== null) clearInterval(session.pollTimer);
  for (const rp of session.peers.values()) {
    try {
      rp.pc.close();
    } catch {
      /* yoksay */
    }
    rp.audioEl?.remove();
  }
  for (const t of session.localStream?.getTracks() || []) t.stop();
  for (const t of session.screenStream?.getTracks() || []) t.stop();
  stopSpeaking();
  document.querySelector(".vc-fs")?.remove();
  fsClose = null;
  fsPeer = null;
  session = null;
}

// ============================================================
//  Kurulum / temizlik (main.ts çağırır)
// ============================================================

export function setupVoice(): () => void {
  session = null;
  renderLobby();

  // Sekme kapanırsa sunucuya haber ver (best-effort)
  const onUnload = () => {
    if (session) navigator.sendBeacon?.(leaveUrl(), JSON.stringify({ peerId: session.peerId }));
  };
  window.addEventListener("pagehide", onUnload);

  return () => {
    window.removeEventListener("pagehide", onUnload);
    stopLobbyPoll();
    if (session) {
      leaveVoiceRoom(session.roomId, session.peerId, false).catch(() => {});
      teardownCall();
    }
    document.querySelector(".chat-name-overlay")?.remove();
    document.querySelector(".vc-fs")?.remove();
  };
}

/** sendBeacon için ayrıl URL'i (BASE ön ekiyle). */
function leaveUrl(): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${base}/api/voice/rooms/${session?.roomId}/leave`;
}
