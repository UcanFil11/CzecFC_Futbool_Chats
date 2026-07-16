// Czech FC — uygulama yapılandırması

// Admin paneline erişim için GİZLİ hash yolu.
// Hesap sistemi yok; panele yalnızca bu yolu bilen girebilir.
// Erişim: site adresinin sonuna bu hash eklenir, örnekler:
//   http://localhost:5173/#/panel-7q9k2m5x
//   https://www.czechfc.xyz/yeni/#/panel-7q9k2m5x
//
// NOT: Bu yöntem "gizli adres" temelli basit bir korumadır (gerçek kimlik
// doğrulama değil). İleride sunucu-backend eklendiğinde yetki sunucuda
// kontrol edilmelidir. Yolu değiştirmek için aşağıdaki değeri düzenleyin.
export const ADMIN_HASH = "#/panel-7q9k2m5x";

// "Bizim takım" tespiti için kullanılan ad parçası.
// Takım adı bunu içeriyorsa (büyük/küçük harf duyarsız) G/B/M bu taraftan hesaplanır.
export const US_NEEDLE = "czech";

// ---- Canlı yenileme (polling) aralıkları ----
// Sohbet WhatsApp gibi sık yenilenir; maç/haber verisi biraz daha seyrek.
// Sekme arka plandayken (document.hidden) yoklama yapılmaz.
export const CHAT_POLL_MS = 2500;
export const STATE_POLL_MS = 6000;
