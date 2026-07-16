// Czech FC — Backend API
// Tüm veriyi sunucuda JSON dosyasında tutar.
// Frontend store.ts bu API'yi çağırır; tarayıcıda hiçbir şey depolanmaz.

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = parseInt(process.env.PORT || "4400", 10);
// Tüm veri PROJE klasörünün içindeki "database" klasöründe durur:
//   /root/Desktop/CzechFC/database/state.json  +  .../database/uploads/
// Bu klasör /root altında olduğu için nginx doğrudan okuyamaz; resimler
// Express'in express.static'i ile servis edilir (nginx /yeni/uploads/ → buraya proxy).
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "database");
const DATA_FILE = path.join(DATA_DIR, "state.json");
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, "uploads");

const app = express();
app.use(express.json({ limit: "25mb" }));

// Yüklenen resimleri servis et (nginx /yeni/uploads/ buraya proxy'ler)
app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "30d" }));

// ---- Veri okuma/yazma ----

function emptyStats() {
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

function defaultSettings() {
  // Yazılı ve sesli sohbetin açık/kapalı olma durumu (admin panelden değişir).
  return { chatEnabled: true, voiceEnabled: true };
}

function seedState() {
  return { matches: [], news: [], edits: [], chat: [], profiles: {}, settings: defaultSettings() };
}

// Sohbet ayarları
const CHAT_LIMIT = 200; // saklanan en yeni mesaj sayısı
const NAME_COOLDOWN_MS = 60 * 60 * 1000; // görünen adı değiştirmek için bekleme (1 saat)

function uid() {
  return crypto.randomUUID();
}

function load() {
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf-8");
    const s = JSON.parse(raw);
    // migrate
    const matches = (s.matches || []).map((m) => ({
      ...m,
      goals: m.goals || [],
      moments: m.moments || [],
      stats: { ...emptyStats(), ...(m.stats || {}) },
    }));
    const news = (s.news || []).map((n) => ({
      id: n.id,
      title: n.title || "",
      cover: n.cover || "",
      date: n.date || "",
      // Eski {body} alanını tek metin bloğuna dönüştür
      blocks: n.blocks || (n.body ? [{ id: uid(), type: "text", text: n.body }] : []),
      comments: n.comments || [],
      createdAt: n.createdAt || Date.now(),
    }));
    const edits = (s.edits || []).map((e) => ({
      id: e.id,
      title: e.title || "",
      desc: e.desc || "",
      video: e.video || "",
      date: e.date || "",
      createdAt: e.createdAt || Date.now(),
    }));
    const chat = (s.chat || []).slice(-CHAT_LIMIT);
    const profiles = s.profiles || {};
    const settings = { ...defaultSettings(), ...(s.settings || {}) };
    return { matches, news, edits, chat, profiles, settings };
  } catch {
    return seedState();
  }
}

function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), "utf-8");
}

// ---- Kullanılmayan resimleri temizle (çöp toplama) ----
// Yeni yüklenip henüz kaydedilmemiş resimleri yanlışlıkla silmemek için
// son 30 dakikada oluşturulan dosyalara dokunulmaz.
const ORPHAN_GRACE_MS = 30 * 60 * 1000;

function collectUsedImages(state) {
  const used = new Set();
  for (const n of state.news || []) {
    if (n.cover) used.add(path.basename(n.cover));
    for (const b of n.blocks || []) {
      // Resim, video ve ses blokları korunur (kullanılmayan dosyalar silinirken)
      if ((b.type === "image" || b.type === "video" || b.type === "audio") && b.src)
        used.add(path.basename(b.src));
    }
  }
  // Editlerin videoları korunur
  for (const e of state.edits || []) {
    if (e.video) used.add(path.basename(e.video));
  }
  // Sohbette paylaşılan resim/video/ses/dosya da korunur
  for (const c of state.chat || []) {
    if (c.image) used.add(path.basename(c.image));
    if (c.video) used.add(path.basename(c.video));
    if (c.audio) used.add(path.basename(c.audio));
    if (c.file) used.add(path.basename(c.file));
  }
  // Profil fotoğrafları korunur (uploads/image/pp/)
  for (const cid in state.profiles || {}) {
    const p = state.profiles[cid];
    if (p && p.photo) used.add(path.basename(p.photo));
  }
  return used;
}

// UPLOAD_DIR'i (ve alt klasörlerini) özyinelemeli gezip tüm dosya yollarını verir.
function listFilesRec(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRec(fp));
    else out.push(fp);
  }
  return out;
}

function cleanupOrphans() {
  try {
    const used = collectUsedImages(load());
    const now = Date.now();
    let removed = 0;
    // Alt klasörler (image/video/audio/document) dahil tüm dosyaları tara
    for (const fp of listFilesRec(UPLOAD_DIR)) {
      if (used.has(path.basename(fp))) continue;
      try {
        if (now - fs.statSync(fp).mtimeMs < ORPHAN_GRACE_MS) continue; // çok yeni
        fs.unlinkSync(fp);
        removed++;
      } catch {
        /* yoksay */
      }
    }
    if (removed) console.log(`Kullanılmayan ${removed} dosya silindi.`);
  } catch {
    /* uploads yoksa vb. yoksay */
  }
}

// İlk çalıştırmada dosya yoksa oluştur
if (!fs.existsSync(DATA_FILE)) {
  save(seedState());
}

// ---- Yorum gizleme (sanitize) ----
// İstemci kimliği (clientId) DIŞARI verilmez; yerine yorumun istek sahibine
// ait olup olmadığını belirten `mine` bayrağı eklenir.
function sanitizeNews(n, cid) {
  return {
    ...n,
    comments: (n.comments || []).map((c) => ({
      id: c.id,
      name: c.name,
      text: c.text,
      createdAt: c.createdAt,
      mine: !!cid && c.clientId === cid,
    })),
  };
}

function sanitizeState(state, cid) {
  return {
    matches: state.matches,
    news: (state.news || []).map((n) => sanitizeNews(n, cid)),
    edits: state.edits || [],
    settings: { ...defaultSettings(), ...(state.settings || {}) },
  };
}

// ---- API ----

// Tüm state'i döndür (cid: istek sahibinin cihaz kimliği)
app.get("/api/state", (req, res) => {
  res.json(sanitizeState(load(), req.query.cid));
});

// Maç ekle
app.post("/api/matches", (req, res) => {
  const { date, time, team1, team2 } = req.body;
  if (!team1 || !team2) return res.status(400).json({ error: "team1 ve team2 gerekli" });
  const state = load();
  const m = {
    id: uid(),
    date: date || new Date().toISOString().slice(0, 10),
    time: time || "00:00",
    team1: team1.trim(),
    team2: team2.trim(),
    phase: "live",
    goals: [],
    stats: emptyStats(),
    moments: [],
    createdAt: Date.now(),
  };
  state.matches.push(m);
  save(state);
  res.json(m);
});

// Maç sil
app.delete("/api/matches/:id", (req, res) => {
  const state = load();
  state.matches = state.matches.filter((m) => m.id !== req.params.id);
  save(state);
  res.json({ ok: true });
});

// Maç bitir
app.post("/api/matches/:id/finish", (req, res) => {
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.phase = "finished";
  save(state);
  res.json(m);
});

// Gol ekle
app.post("/api/matches/:id/goals", (req, res) => {
  const { team, player, minute } = req.body;
  if (!player || minute === undefined) return res.status(400).json({ error: "player ve minute gerekli" });
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.goals.push({ id: uid(), team: Number(team), player: player.trim(), minute: Number(minute) });
  save(state);
  res.json(m);
});

// Gol sil
app.delete("/api/matches/:id/goals/:gid", (req, res) => {
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.goals = m.goals.filter((g) => g.id !== req.params.gid);
  save(state);
  res.json(m);
});

// İstatistik güncelle
app.put("/api/matches/:id/stats", (req, res) => {
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.stats = { ...emptyStats(), ...req.body };
  save(state);
  res.json(m);
});

// Önemli dakika ekle
app.post("/api/matches/:id/moments", (req, res) => {
  const { minute, type, team, text } = req.body;
  if (minute === undefined) return res.status(400).json({ error: "minute gerekli" });
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.moments.push({ id: uid(), minute: Number(minute), type: type || "info", team: Number(team) || 0, text: (text || "").trim() });
  save(state);
  res.json(m);
});

// Önemli dakika sil
app.delete("/api/matches/:id/moments/:moid", (req, res) => {
  const state = load();
  const m = state.matches.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Maç bulunamadı" });
  m.moments = m.moments.filter((mo) => mo.id !== req.params.moid);
  save(state);
  res.json(m);
});

// Yüklenen dosyalar türe göre alt klasörlere ayrılır: uploads/<tür>/<uuid>.<ext>
// tür: image | video | audio | document
function uploadTarget(kind, ext) {
  const dir = path.join(UPLOAD_DIR, kind);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${uid()}.${ext}`;
  return { file: path.join(dir, name), src: `uploads/${kind}/${name}` };
}

// Resim yükle (base64 dataURL) → uploads/image/ altına yaz, yolunu döndür
app.post("/api/upload", (req, res) => {
  const data = (req.body && req.body.data) || "";
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(data);
  if (!m) return res.status(400).json({ error: "Geçersiz resim verisi" });
  const ext = /^jpe?g$/i.test(m[1]) ? "jpg" : m[1].toLowerCase();
  const buf = Buffer.from(m[2], "base64");
  const { file, src } = uploadTarget("image", ext);
  fs.writeFileSync(file, buf);
  try {
    fs.chmodSync(file, 0o644);
  } catch {
    /* yoksay */
  }
  res.json({ src });
});

// Ham ikili dosya (video/ses) → diske yaz, yolunu döndür.
// Resimden farklı olarak base64/JSON yerine dosya doğrudan gövdede gelir
// (medya büyük olabildiği için). Uzantı, içerik tipi başlığından bulunur.
const VIDEO_EXT = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/ogg": "ogv",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
};
const AUDIO_EXT = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "weba",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
};

// İçerik tipinden uzantı bulur (video/ses için).
function extFromCT(req, map, fallback) {
  const ct = String(req.headers["content-type"] || "").toLowerCase().split(";")[0].trim();
  return map[ct] || fallback;
}

// Orijinal dosya adından uzantı bulur (belge için — X-File-Name başlığı).
function extFromName(req) {
  const fn = decodeURIComponent(String(req.headers["x-file-name"] || ""));
  const m = /\.([a-z0-9]{1,8})$/i.exec(fn);
  return m ? m[1].toLowerCase() : "";
}

// Dosya gövdeyi doğrudan diske AKITARAK yazar (belleğe almaz) → boyut sınırı yok.
// Böylece yüzlerce MB / GB video sorunsuz yüklenir ve RAM şişmez.
function streamUpload(req, res, kind, ext) {
  const { file, src } = uploadTarget(kind, ext);
  const ws = fs.createWriteStream(file);

  const fail = (msg) => {
    ws.destroy();
    fs.unlink(file, () => {});
    if (!res.headersSent) res.status(500).json({ error: msg });
  };

  req.on("error", () => fail("Yükleme kesildi"));
  ws.on("error", () => fail("Diske yazılamadı"));
  ws.on("finish", () => {
    if (ws.bytesWritten === 0) {
      fs.unlink(file, () => {});
      return res.status(400).json({ error: "Boş dosya" });
    }
    try {
      fs.chmodSync(file, 0o644);
    } catch {
      /* yoksay */
    }
    res.json({ src });
  });

  req.pipe(ws);
}

// Video yükle (boyut sınırı YOK) → uploads/video/
app.post("/api/upload-video", (req, res) =>
  streamUpload(req, res, "video", extFromCT(req, VIDEO_EXT, "mp4"))
);

// Ses yükle (boyut sınırı YOK) → uploads/audio/
app.post("/api/upload-audio", (req, res) =>
  streamUpload(req, res, "audio", extFromCT(req, AUDIO_EXT, "mp3"))
);

// Belge/dosya yükle (boyut sınırı YOK) → uploads/document/
app.post("/api/upload-document", (req, res) =>
  streamUpload(req, res, "document", extFromName(req) || "bin")
);

function normBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .filter(
      (b) =>
        b && (b.type === "text" || b.type === "image" || b.type === "video" || b.type === "audio")
    )
    .map((b) =>
      b.type === "text"
        ? { id: b.id || uid(), type: "text", text: String(b.text || "") }
        : { id: b.id || uid(), type: b.type, src: String(b.src || "") }
    )
    .filter((b) => (b.type === "text" ? b.text.trim() !== "" : b.src !== ""));
}

// Haber ekle
app.post("/api/news", (req, res) => {
  const { title, cover, date, blocks } = req.body;
  if (!title) return res.status(400).json({ error: "title gerekli" });
  const state = load();
  const item = {
    id: uid(),
    title: title.trim(),
    cover: cover || "",
    date: date || new Date().toISOString().slice(0, 10),
    blocks: normBlocks(blocks),
    comments: [],
    createdAt: Date.now(),
  };
  state.news.push(item);
  save(state);
  res.json(sanitizeNews(item));
});

// Haber güncelle
app.put("/api/news/:id", (req, res) => {
  const { title, cover, date, blocks } = req.body;
  const state = load();
  const n = state.news.find((x) => x.id === req.params.id);
  if (!n) return res.status(404).json({ error: "Haber bulunamadı" });
  if (title !== undefined) n.title = title.trim();
  if (cover !== undefined) n.cover = cover;
  if (date !== undefined) n.date = date;
  if (blocks !== undefined) n.blocks = normBlocks(blocks);
  save(state);
  cleanupOrphans(); // kapak/blok değişince eskileri sil
  res.json(sanitizeNews(n));
});

// Haber sil
app.delete("/api/news/:id", (req, res) => {
  const state = load();
  state.news = state.news.filter((n) => n.id !== req.params.id);
  save(state);
  cleanupOrphans(); // silinen haberin resimlerini sil
  res.json({ ok: true });
});

// ---- Editler (video klipleri) ----

// Edit ekle
app.post("/api/edits", (req, res) => {
  const { title, desc, video, date } = req.body;
  if (!title) return res.status(400).json({ error: "title gerekli" });
  const state = load();
  const item = {
    id: uid(),
    title: title.trim(),
    desc: (desc || "").trim(),
    video: video || "",
    date: date || new Date().toISOString().slice(0, 10),
    createdAt: Date.now(),
  };
  if (!state.edits) state.edits = [];
  state.edits.push(item);
  save(state);
  res.json(item);
});

// Edit güncelle
app.put("/api/edits/:id", (req, res) => {
  const { title, desc, video, date } = req.body;
  const state = load();
  const e = (state.edits || []).find((x) => x.id === req.params.id);
  if (!e) return res.status(404).json({ error: "Edit bulunamadı" });
  if (title !== undefined) e.title = title.trim();
  if (desc !== undefined) e.desc = desc.trim();
  if (video !== undefined) e.video = video;
  if (date !== undefined) e.date = date;
  save(state);
  cleanupOrphans(); // video değişince eskisini sil
  res.json(e);
});

// Edit sil
app.delete("/api/edits/:id", (req, res) => {
  const state = load();
  state.edits = (state.edits || []).filter((e) => e.id !== req.params.id);
  save(state);
  cleanupOrphans(); // silinen editin videosunu sil
  res.json({ ok: true });
});

// Yorum ekle (clientId = yorumu yapan cihazın gizli kimliği)
app.post("/api/news/:id/comments", (req, res) => {
  const { name, text, clientId } = req.body;
  if (!name || !text) return res.status(400).json({ error: "name ve text gerekli" });
  const state = load();
  const n = state.news.find((x) => x.id === req.params.id);
  if (!n) return res.status(404).json({ error: "Haber bulunamadı" });
  if (!n.comments) n.comments = [];
  n.comments.push({
    id: uid(),
    name: String(name).trim().slice(0, 40),
    text: String(text).trim().slice(0, 2000),
    clientId: clientId || "",
    createdAt: Date.now(),
  });
  save(state);
  res.json(sanitizeNews(n, clientId));
});

// Yorum düzenle (yalnızca sahibi — clientId eşleşmeli)
app.put("/api/news/:id/comments/:cid", (req, res) => {
  const { clientId, text } = req.body;
  if (!text) return res.status(400).json({ error: "text gerekli" });
  const state = load();
  const n = state.news.find((x) => x.id === req.params.id);
  if (!n) return res.status(404).json({ error: "Haber bulunamadı" });
  const c = (n.comments || []).find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: "Yorum bulunamadı" });
  if (!clientId || c.clientId !== clientId)
    return res.status(403).json({ error: "Bu yorumu düzenleme yetkin yok" });
  c.text = String(text).trim().slice(0, 2000);
  save(state);
  res.json(sanitizeNews(n, clientId));
});

// Yorum sil — clientId gönderilirse sahibi olmalı; gönderilmezse admin (serbest)
app.delete("/api/news/:id/comments/:cid", (req, res) => {
  const reqCid = req.body && req.body.clientId;
  const state = load();
  const n = state.news.find((x) => x.id === req.params.id);
  if (!n) return res.status(404).json({ error: "Haber bulunamadı" });
  const c = (n.comments || []).find((x) => x.id === req.params.cid);
  if (!c) return res.status(404).json({ error: "Yorum bulunamadı" });
  if (reqCid !== undefined && c.clientId !== reqCid)
    return res.status(403).json({ error: "Bu yorumu silme yetkin yok" });
  n.comments = n.comments.filter((x) => x.id !== req.params.cid);
  save(state);
  res.json(sanitizeNews(n, reqCid));
});

// ---- Sohbet (canlı) ----
// Mesajlar state.chat içinde; en yeni CHAT_LIMIT kadar saklanır.
// Görünen adlar state.profiles[clientId] = { name, nameChangedAt }.

function nameError(name) {
  const n = String(name || "").trim();
  if (n.length < 2) return "İsim en az 2 karakter olmalı";
  if (n.length > 20) return "İsim en fazla 20 karakter olabilir";
  return null;
}

// İstemciye dönen sohbet görünümü: clientId gizlenir, `mine` eklenir,
// ayrıca isteyenin kendi profili (ad + adı ne zaman değiştirebileceği).
function chatView(state, cid) {
  const profiles = state.profiles || {};
  const messages = (state.chat || []).map((m) => ({
    id: m.id,
    name: m.name,
    text: m.text,
    image: m.image || "",
    video: m.video || "",
    audio: m.audio || "",
    file: m.file || "",
    fileName: m.fileName || "",
    // Gönderenin GÜNCEL profil fotoğrafı (varsa) — pp değişince mesajlarda da güncellenir
    photo: (profiles[m.clientId] && profiles[m.clientId].photo) || "",
    createdAt: m.createdAt,
    mine: !!cid && m.clientId === cid,
  }));
  const prof = (cid && profiles[cid]) || null;
  const me = {
    name: prof ? prof.name : "",
    photo: prof ? prof.photo || "" : "",
    // Adı bir sonraki değiştirebileceği zaman (epoch ms); 0 = hemen
    nextNameChangeAt: prof ? (prof.nameChangedAt || 0) + NAME_COOLDOWN_MS : 0,
  };
  const s = { ...defaultSettings(), ...(state.settings || {}) };
  // Sohbet/sesli sohbetin açık olup olmadığı da gönderilir; sayfa canlı tepki verir.
  return { messages, me, chatEnabled: s.chatEnabled, voiceEnabled: s.voiceEnabled };
}

// Sohbeti getir (polling buraya sık sık gelir)
app.get("/api/chat", (req, res) => {
  res.json(chatView(load(), req.query.cid));
});

// Görünen adı belirle / değiştir (1 saat kuralı sunucuda denetlenir)
app.post("/api/profile", (req, res) => {
  const { clientId, name } = req.body || {};
  if (!clientId) return res.status(400).json({ error: "clientId gerekli" });
  const err = nameError(name);
  if (err) return res.status(400).json({ error: err });
  const state = load();
  if (!state.profiles) state.profiles = {};
  const prof = state.profiles[clientId];
  const now = Date.now();
  if (prof && prof.nameChangedAt && now - prof.nameChangedAt < NAME_COOLDOWN_MS) {
    const waitMs = NAME_COOLDOWN_MS - (now - prof.nameChangedAt);
    return res.status(429).json({
      error: "Adını değiştirmek için beklemelisin",
      waitMs,
      nextNameChangeAt: prof.nameChangedAt + NAME_COOLDOWN_MS,
    });
  }
  state.profiles[clientId] = {
    name: String(name).trim(),
    nameChangedAt: now,
    photo: (prof && prof.photo) || "", // ad değişince mevcut pp korunur
  };
  save(state);
  res.json(chatView(state, clientId));
});

// Profil fotoğrafı belirle / sil.
// data: kare kırpılmış resim dataURL'i (belirlemek için) ya da boş (silmek için).
// Fotoğraflar uploads/image/pp/ altına yazılır (profil fotosu olduğu belli olsun diye).
app.post("/api/profile-photo", (req, res) => {
  const { clientId, data } = req.body || {};
  if (!clientId) return res.status(400).json({ error: "clientId gerekli" });
  const state = load();
  if (!state.profiles) state.profiles = {};
  const prof = state.profiles[clientId];
  if (!prof || !prof.name) return res.status(400).json({ error: "Önce görünen adını belirle" });

  if (!data) {
    // Sil
    prof.photo = "";
    save(state);
    cleanupOrphans(); // eski fotoğraf dosyasını temizle
    return res.json(chatView(state, clientId));
  }

  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(String(data));
  if (!m) return res.status(400).json({ error: "Geçersiz resim verisi" });
  const ext = /^jpe?g$/i.test(m[1]) ? "jpg" : m[1].toLowerCase();
  const buf = Buffer.from(m[2], "base64");
  const dir = path.join(UPLOAD_DIR, "image", "pp");
  fs.mkdirSync(dir, { recursive: true });
  const name = `${uid()}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  try {
    fs.chmodSync(path.join(dir, name), 0o644);
  } catch {
    /* yoksay */
  }
  prof.photo = `uploads/image/pp/${name}`;
  save(state);
  cleanupOrphans(); // eski pp'yi sil
  res.json(chatView(state, clientId));
});

// Mesaj gönder (önce ad belirlenmiş olmalı)
app.post("/api/chat", (req, res) => {
  const { clientId, text, image, video, audio, file, fileName } = req.body || {};
  if (!clientId) return res.status(400).json({ error: "clientId gerekli" });
  const state = load();
  if (!state.settings || state.settings.chatEnabled === false)
    return res.status(403).json({ error: "Sohbet şu anda kapalı" });
  const prof = state.profiles && state.profiles[clientId];
  if (!prof || !prof.name) return res.status(400).json({ error: "Önce görünen adını belirle" });
  const body = String(text || "").trim().slice(0, 2000);
  const img = String(image || "").trim();
  const vid = String(video || "").trim();
  const aud = String(audio || "").trim();
  const fl = String(file || "").trim();
  const fname = String(fileName || "").trim().slice(0, 200);
  if (!body && !img && !vid && !aud && !fl)
    return res.status(400).json({ error: "Boş mesaj gönderilemez" });
  if (!state.chat) state.chat = [];
  state.chat.push({
    id: uid(),
    clientId,
    name: prof.name,
    text: body,
    image: img,
    video: vid,
    audio: aud,
    file: fl,
    fileName: fname,
    createdAt: Date.now(),
  });
  // Yalnızca en yeni CHAT_LIMIT mesajı sakla
  if (state.chat.length > CHAT_LIMIT) state.chat = state.chat.slice(-CHAT_LIMIT);
  save(state);
  res.json(chatView(state, clientId));
});

// Mesaj düzenle (yalnızca sahibi — clientId eşleşmeli)
app.put("/api/chat/:id", (req, res) => {
  const { clientId, text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: "text gerekli" });
  const state = load();
  if (!state.settings || state.settings.chatEnabled === false)
    return res.status(403).json({ error: "Sohbet şu anda kapalı" });
  const m = (state.chat || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Mesaj bulunamadı" });
  if (!clientId || m.clientId !== clientId)
    return res.status(403).json({ error: "Bu mesajı düzenleme yetkin yok" });
  m.text = String(text).trim().slice(0, 2000);
  save(state);
  res.json(chatView(state, clientId));
});

// Mesaj sil — clientId verilirse sahibi olmalı; verilmezse admin (serbest)
app.delete("/api/chat/:id", (req, res) => {
  const reqCid = req.body && req.body.clientId;
  const state = load();
  const m = (state.chat || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Mesaj bulunamadı" });
  if (reqCid !== undefined && m.clientId !== reqCid)
    return res.status(403).json({ error: "Bu mesajı silme yetkin yok" });
  state.chat = (state.chat || []).filter((x) => x.id !== req.params.id);
  save(state);
  cleanupOrphans(); // silinen mesajın resmi varsa temizlensin
  res.json(chatView(state, reqCid));
});

// ---- Ayarlar (yazılı/sesli sohbeti aç-kapat) ----
// Admin panelden çağrılır. Sitenin geri kalanı gibi kimlik doğrulama yok
// (gizli admin adresi ile korunur). voiceEnabled=false → tüm sesli odalar kapanır.

app.put("/api/settings", (req, res) => {
  const { chatEnabled, voiceEnabled } = req.body || {};
  const state = load();
  state.settings = { ...defaultSettings(), ...(state.settings || {}) };
  if (chatEnabled !== undefined) state.settings.chatEnabled = !!chatEnabled;
  if (voiceEnabled !== undefined) state.settings.voiceEnabled = !!voiceEnabled;
  save(state);
  // Sesli sohbet kapatıldıysa açık olan tüm odaları anında kapat.
  if (state.settings.voiceEnabled === false) closeAllVoiceRooms("voiceDisabled");
  res.json(state.settings);
});

// ---- Sesli sohbet (WebRTC sinyalleşmesi) ----
// Odalar yalnızca BELLEKTE tutulur (state.json'a yazılmaz); sunucu yeniden
// başlarsa sıfırlanır. Ses/görüntü sunucudan GEÇMEZ — burada sadece eşler
// birbirini bulup WebRTC bağlantısı kurabilsin diye SDP/ICE mesajları taşınır.

// STUN sunucuları (NAT geçişi). TURN gerekiyorsa VOICE_ICE env'i ile eklenebilir:
//   VOICE_ICE='[{"urls":"turn:host:3478","username":"u","credential":"p"}]'
let ICE_SERVERS = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];
try {
  if (process.env.VOICE_ICE) ICE_SERVERS = JSON.parse(process.env.VOICE_ICE);
} catch {
  console.warn("VOICE_ICE çözümlenemedi, varsayılan STUN kullanılıyor.");
}

const voiceRooms = new Map(); // id -> room
const VOICE_PEER_TTL_MS = 12 * 1000; // bu süre poll yapmayan eş "kopmuş" sayılır
const VOICE_EMPTY_TTL_MS = 5 * 60 * 1000; // boş oda 5 dk sonra kapanır
const VOICE_NAME_MAX = 40;

function voiceEnabled() {
  const st = load();
  return !st.settings || st.settings.voiceEnabled !== false;
}

// Eşin dışarı verilen (şifresiz, mailbox'sız) görünümü.
function peerView(p) {
  return {
    peerId: p.peerId,
    name: p.name,
    photo: p.photo || "",
    muted: !!p.muted,
    deafened: !!p.deafened,
    sharing: !!p.sharing,
  };
}

// Oda özeti (lobi + admin listesi). Şifre asla dönmez.
function roomSummary(room) {
  const peers = [...room.peers.values()];
  return {
    id: room.id,
    name: room.name,
    count: peers.length,
    participants: peers.map((p) => p.name),
    hasPassword: !!room.password,
    sharingCount: peers.filter((p) => p.sharing).length,
  };
}

function closeAllVoiceRooms(reason) {
  for (const room of voiceRooms.values()) room.closedReason = reason || "closed";
  // İşaretle; poll edenler "closed" görüp temizlensin diye kısa süre tutup sonra sil.
  setTimeout(() => {
    for (const [id, room] of [...voiceRooms.entries()]) {
      if (room.closedReason) voiceRooms.delete(id);
    }
  }, VOICE_PEER_TTL_MS);
}

// Oda oluştur + kurucuyu içeri al.
app.post("/api/voice/rooms", (req, res) => {
  if (!voiceEnabled()) return res.status(403).json({ error: "Sesli sohbet şu anda kapalı" });
  const { clientId, displayName, name, password, photo } = req.body || {};
  if (!clientId) return res.status(400).json({ error: "clientId gerekli" });
  const roomName = String(name || "").trim().slice(0, VOICE_NAME_MAX);
  const dName = String(displayName || "").trim().slice(0, 20);
  if (roomName.length < 2) return res.status(400).json({ error: "Oda adı en az 2 karakter olmalı" });
  if (!dName) return res.status(400).json({ error: "Önce görünen adını belirle" });
  const room = {
    id: uid(),
    name: roomName,
    password: String(password || ""),
    hostClientId: clientId,
    createdAt: Date.now(),
    emptySince: null,
    closedReason: null,
    peers: new Map(),
  };
  const peer = {
    peerId: uid(),
    clientId,
    name: dName,
    photo: String(photo || ""),
    muted: false,
    deafened: false,
    sharing: false,
    lastSeen: Date.now(),
    mailbox: [],
  };
  room.peers.set(peer.peerId, peer);
  voiceRooms.set(room.id, room);
  res.json({ room: { id: room.id, name: room.name }, peerId: peer.peerId, iceServers: ICE_SERVERS, peers: [] });
});

// Odaları listele (lobi + admin). voiceEnabled de dönülür → lobi canlı tepki verir.
app.get("/api/voice/rooms", (req, res) => {
  res.json({
    voiceEnabled: voiceEnabled(),
    rooms: [...voiceRooms.values()].filter((r) => !r.closedReason).map(roomSummary),
  });
});

// Odaya katıl.
app.post("/api/voice/rooms/:id/join", (req, res) => {
  if (!voiceEnabled()) return res.status(403).json({ error: "Sesli sohbet şu anda kapalı" });
  const { clientId, displayName, password, photo } = req.body || {};
  if (!clientId) return res.status(400).json({ error: "clientId gerekli" });
  const room = voiceRooms.get(req.params.id);
  if (!room || room.closedReason) return res.status(404).json({ error: "Oda bulunamadı" });
  if (room.password && String(password || "") !== room.password)
    return res.status(403).json({ error: "Şifre yanlış" });
  const dName = String(displayName || "").trim().slice(0, 20);
  if (!dName) return res.status(400).json({ error: "Önce görünen adını belirle" });
  const others = [...room.peers.values()].map(peerView);
  const peer = {
    peerId: uid(),
    clientId,
    name: dName,
    photo: String(photo || ""),
    muted: false,
    deafened: false,
    sharing: false,
    lastSeen: Date.now(),
    mailbox: [],
  };
  room.peers.set(peer.peerId, peer);
  room.emptySince = null;
  res.json({
    room: { id: room.id, name: room.name },
    peerId: peer.peerId,
    iceServers: ICE_SERVERS,
    peers: others,
    isHost: room.hostClientId === clientId,
  });
});

// Heartbeat + bekleyen sinyalleri ve güncel katılımcıları çek.
app.get("/api/voice/rooms/:id/poll", (req, res) => {
  const room = voiceRooms.get(req.params.id);
  if (!room || room.closedReason)
    return res.json({ closed: true, reason: (room && room.closedReason) || "closed" });
  const peer = room.peers.get(req.query.peerId);
  if (!peer) return res.json({ closed: true, reason: "removed" });
  peer.lastSeen = Date.now();
  const signals = peer.mailbox;
  peer.mailbox = [];
  res.json({
    signals,
    peers: [...room.peers.values()].filter((p) => p.peerId !== peer.peerId).map(peerView),
    isHost: room.hostClientId === peer.clientId,
  });
});

// WebRTC sinyali gönder (offer/answer/ice) — hedef eşin kutusuna bırakılır.
app.post("/api/voice/rooms/:id/signal", (req, res) => {
  const { from, to, type, data } = req.body || {};
  const room = voiceRooms.get(req.params.id);
  if (!room || room.closedReason) return res.status(404).json({ error: "Oda yok" });
  const target = room.peers.get(to);
  if (!target) return res.status(404).json({ error: "Hedef eş yok" });
  target.mailbox.push({ from, type, data });
  if (target.mailbox.length > 200) target.mailbox = target.mailbox.slice(-200);
  res.json({ ok: true });
});

// Kendi durumunu güncelle (mikrofon/sağır/ekran paylaşımı).
app.post("/api/voice/rooms/:id/state", (req, res) => {
  const { peerId, muted, deafened, sharing } = req.body || {};
  const room = voiceRooms.get(req.params.id);
  if (!room || room.closedReason) return res.status(404).json({ error: "Oda yok" });
  const peer = room.peers.get(peerId);
  if (!peer) return res.status(404).json({ error: "Eş yok" });
  if (muted !== undefined) peer.muted = !!muted;
  if (deafened !== undefined) peer.deafened = !!deafened;
  if (sharing !== undefined) peer.sharing = !!sharing;
  peer.lastSeen = Date.now();
  res.json({ ok: true });
});

// Odadan ayrıl. close=true ve host ise oda tamamen kapanır.
app.post("/api/voice/rooms/:id/leave", (req, res) => {
  const { peerId, close } = req.body || {};
  const room = voiceRooms.get(req.params.id);
  if (!room) return res.json({ ok: true });
  const peer = room.peers.get(peerId);
  if (close && peer && room.hostClientId === peer.clientId) {
    room.closedReason = "closed";
    setTimeout(() => voiceRooms.delete(room.id), VOICE_PEER_TTL_MS);
    return res.json({ ok: true, closed: true });
  }
  if (peer) room.peers.delete(peerId);
  if (room.peers.size === 0) room.emptySince = Date.now();
  res.json({ ok: true });
});

// Admin: odayı kapat.
app.delete("/api/voice/rooms/:id", (req, res) => {
  const room = voiceRooms.get(req.params.id);
  if (room) {
    room.closedReason = "closed";
    setTimeout(() => voiceRooms.delete(room.id), VOICE_PEER_TTL_MS);
  }
  res.json({ ok: true });
});

// Sesli oda bakımı: kopmuş eşleri at, boş kalan odaları 5 dk sonra kapat.
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of [...voiceRooms.entries()]) {
    if (room.closedReason) continue;
    for (const [pid, p] of [...room.peers.entries()]) {
      if (now - p.lastSeen > VOICE_PEER_TTL_MS) room.peers.delete(pid);
    }
    if (room.peers.size === 0) {
      if (!room.emptySince) room.emptySince = now;
      else if (now - room.emptySince > VOICE_EMPTY_TTL_MS) voiceRooms.delete(id);
    } else {
      room.emptySince = null;
    }
  }
}, 5 * 1000);

const HOST = process.env.HOST || "0.0.0.0";
const server = app.listen(PORT, HOST, () => {
  console.log(`Czech FC API → http://${HOST}:${PORT} (veri: ${DATA_FILE})`);
});
// Büyük/yavaş video yüklemeleri yarıda kesilmesin: istek ve soket zaman aşımı kapalı
server.requestTimeout = 0;
server.timeout = 0;

// Periyodik çöp toplama: haber işlemi beklemeden, her 30 dakikada bir
// kullanılmayan (ve 30 dk'dan eski) resimleri otomatik temizle.
const CLEANUP_INTERVAL_MS = 30 * 60 * 1000;
setInterval(cleanupOrphans, CLEANUP_INTERVAL_MS);
