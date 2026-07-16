// Czech FC — uygulama genelinde kullanılan tip tanımları

/** Maçın durumu: canlı (devam ediyor) ya da bitmiş. */
export type MatchPhase = "live" | "finished";

/** Hangi takım: 1 = soldaki (team1), 2 = sağdaki (team2). */
export type TeamSide = 1 | 2;

/** Bir gol kaydı — skor goller sayılarak hesaplanır. */
export interface Goal {
  id: string;
  team: TeamSide;
  player: string;
  minute: number;
}

export type MomentType = "goal" | "yellow" | "red" | "sub" | "info";

/** Maç detayındaki "Önemli Dakikalar" listesinde gösterilen olay. */
export interface KeyMoment {
  id: string;
  minute: number;
  type: MomentType;
  /** 0 = nötr/her iki takım dışı */
  team: TeamSide | 0;
  text: string;
}

/** İstatistik anahtarları (detay sayfasındaki tablo). */
export type StatKey =
  | "shots"
  | "shotsOnTarget"
  | "possession"
  | "passes"
  | "passAccuracy"
  | "fouls"
  | "yellow"
  | "red"
  | "offside"
  | "corner";

/** Her istatistik [team1, team2] değer çifti. */
export type MatchStats = Record<StatKey, [number, number]>;

export interface Match {
  id: string;
  /** Maç tarihi "YYYY-MM-DD" */
  date: string;
  /** Başlangıç saati "HH:MM" */
  time: string;
  /** Soldaki takım */
  team1: string;
  /** Sağdaki takım */
  team2: string;
  phase: MatchPhase;
  goals: Goal[];
  stats: MatchStats;
  moments: KeyMoment[];
  /** Sıralama için oluşturma zaman damgası */
  createdAt: number;
}

/** Haber içeriği bir blok dizisidir: sırayla metin, resim, video ve ses blokları. */
export type NewsBlock =
  | { id: string; type: "text"; text: string }
  | { id: string; type: "image"; src: string }
  | { id: string; type: "video"; src: string }
  | { id: string; type: "audio"; src: string };

export interface NewsComment {
  id: string;
  name: string;
  text: string;
  createdAt: number;
  /** Bu yorum mevcut cihaza mı ait? (sunucu hesaplar; sil/düzenle için) */
  mine?: boolean;
}

export interface NewsItem {
  id: string;
  title: string;
  /** 16:9 kapak resmi yolu (örn. "uploads/abc.jpg") */
  cover: string;
  /** "YYYY-MM-DD" */
  date: string;
  blocks: NewsBlock[];
  comments: NewsComment[];
  createdAt: number;
}

/** Edit (video klip) — Editler sayfasında haberler gibi 2'li ızgarada gösterilir. */
export interface EditItem {
  id: string;
  title: string;
  /** Kısa açıklama (başlığın altında küçük yazı) */
  desc: string;
  /** Video yolu (örn. "uploads/x.mp4") */
  video: string;
  /** "YYYY-MM-DD" */
  date: string;
  createdAt: number;
}

/** Yazılı ve sesli sohbetin açık/kapalı durumu (admin panelden değişir). */
export interface Settings {
  chatEnabled: boolean;
  voiceEnabled: boolean;
}

/** Tüm uygulamanın kalıcı durumu (sunucudaki state.json'da tutulur). */
export interface AppState {
  matches: Match[];
  news: NewsItem[];
  edits: EditItem[];
  settings: Settings;
}

/** Canlı sohbet mesajı (clientId sunucuda kalır, dışarı sızmaz). */
export interface ChatMessage {
  id: string;
  /** Gönderenin o anki görünen adı */
  name: string;
  text: string;
  /** Varsa paylaşılan resmin yolu (örn. "uploads/x.jpg") */
  image: string;
  /** Varsa paylaşılan videonun yolu (örn. "uploads/video/x.mp4") */
  video?: string;
  /** Varsa paylaşılan ses dosyasının yolu (örn. "uploads/audio/x.mp3") */
  audio?: string;
  /** Varsa paylaşılan belge/dosyanın yolu (örn. "uploads/document/x.pdf") */
  file?: string;
  /** Belgenin orijinal adı (indirirken kullanılır) */
  fileName?: string;
  /** Gönderenin güncel profil fotoğrafı yolu (varsa) */
  photo?: string;
  createdAt: number;
  /** Bu mesaj mevcut cihaza mı ait? (sunucu hesaplar) */
  mine: boolean;
}

/** İstek sahibinin sohbet profili. */
export interface ChatMe {
  /** Görünen ad ("" = henüz belirlenmemiş) */
  name: string;
  /** Profil fotoğrafı yolu ("" = yok) */
  photo: string;
  /** Adı bir sonraki değiştirebileceği zaman (epoch ms) */
  nextNameChangeAt: number;
}

export interface ChatView {
  messages: ChatMessage[];
  me: ChatMe;
  /** Yazılı sohbet açık mı? (kapalıysa mesaj gönderilemez) */
  chatEnabled: boolean;
  /** Sesli sohbet açık mı? (kapalıysa lobide uyarı gösterilir) */
  voiceEnabled: boolean;
}

// ---- Sesli sohbet (WebRTC) ----

/** Lobide/adminde listelenen oda özeti (şifre içermez). */
export interface VoiceRoomSummary {
  id: string;
  name: string;
  count: number;
  participants: string[];
  hasPassword: boolean;
  sharingCount: number;
}

/** Oda içindeki bir katılımcı (kendi peerId'in hariç). */
export interface VoicePeer {
  peerId: string;
  name: string;
  photo?: string;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
}

/** Bir eşe gelen WebRTC sinyali. */
export interface VoiceSignal {
  from: string;
  type: "offer" | "answer" | "ice";
  data: unknown;
}

/** Oda kurma/katılma yanıtı. */
export interface VoiceJoinResult {
  room: { id: string; name: string };
  peerId: string;
  iceServers: RTCIceServer[];
  peers: VoicePeer[];
  isHost?: boolean;
}

/** Poll yanıtı: bekleyen sinyaller + güncel katılımcılar. */
export interface VoicePollResult {
  signals?: VoiceSignal[];
  peers?: VoicePeer[];
  isHost?: boolean;
  closed?: boolean;
  reason?: string;
}

export interface ContactInfo {
  address: string;
  email: string;
  phone: string;
  social: { label: string; href: string }[];
}
