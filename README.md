# Vesper

Bilgisayardaki bütün AI'ları (abonelikli araçlar, yerel modeller, görsel motorları) tek pencerede toplar. API anahtarı gerekmez.

## İndir

[Son sürüm](https://github.com/Ryubio/vesper/releases/latest): Windows için `Vesper.exe`, Linux ve macOS için arşiv. Kurulum gerekmez, ayrıntılar `OKU-BENI.txt` dosyasında.

## Kaynaktan çalıştırma

```bash
npm install
npm run build
npm start
```

## Claude ve Antigravity sohbetleri

Tek AI modunda bu iki araçla yapılan sohbet, aracın kendi kaydında da tutulur ve sonraki mesajlar aynı sohbeti sürdürür. Yanıtın altındaki “Claude’da aç” / “Antigravity’de aç” düğmesi sohbeti kendi uygulamasında, yanındaki düğme terminalde açar. Vesper'de silinen sohbet aracın kaydından silinmez.

## Bağlantılar (MCP)

Ayarlar > Bağlantılar, `claude mcp` listesindeki yerleri (Takvim, Drive, Notion…) gösterir; yalnızca seçilenler yüklenir ve yalnızca tek AI sohbetinde kullanılır. Başka bir AI seçiliyken düğme açılırsa bilgiyi Claude Haiku getirir, yanıtı seçili AI yazar. Adından okuma yaptığı anlaşılan araçlar doğrudan çalışır, diğer hepsi için kullanıcıya sorulur. Klasörde çalışırken hesaptaki bağlantılar kapalıdır. Hesap ve izin bilgisi Claude'un kendi ayarında durur.

## Belgeler ve internet

PDF, Word, Excel, sunum ve OpenDocument dosyalarının metni bu bilgisayarda çıkarılır (`server/pdf.js`, `server/documents.js`; dış kütüphane yok). Belge modele sığmazsa yalnızca soruyla ilgili bölümleri verilir ve yanıtta bu söylenir. Taranmış PDF'ler okunamaz.

“İnternet” açıkken Claude kendi aramasını kullanır; yerel ve API modelleri için Vesper arar (DuckDuckGo, olmazsa Bing ve Wikipedia) ve bulduğu sayfaları okur. Yerel ağ adresleri açılmaz.

## Kendiliğinden hazırlanan araçlar

Vesper aboneliklere komut satırı araçlarıyla bağlanır (`claude`, `agy`, `codex`). Araç kurulu değilse önce Claude uygulamasının ve VS Code/Cursor eklentilerinin içindekini kullanır. O da yoksa, uygulaması kurulu olan Claude, Antigravity ve ChatGPT için aracı üreticisinin sunucusundan indirir (130–350 MB), sağlama kodunu doğrular ve `data/tools` klasörüne koyar. İlerleme listenin başında görünür, "Vazgeç" ile durdurulur. Hesaba giriş gerekiyorsa bunu kullanıcı yapar.

## Başkasına verilecek paket

```bash
npm run release
```

`release/` klasörüne Windows (`Vesper.exe`), Linux ve macOS paketlerini yazar. Yalnızca birini üretmek için: `npm run release -- win`, `linux` veya `mac`.
Node.js 26+ ve internet gerekir (resmî Node çalıştırıcıları indirilir, SHA-256 ile doğrulanır). Alıcının bir şey kurması gerekmez.
`data/` klasörü (ayarlar, API anahtarları, sohbetler) pakete girmez; alıcı boş ayarlarla başlar.

## Güncelleme

Uygulama açılınca ve açık kaldıkça saatte bir GitHub'dan `package.json` içindeki `vesper.updateRepo` deposunun son sürüm numarasını sorar; başka bilgi göndermez. Alan boşsa istek gitmez.

Paketlenmiş sürümde “Güncelle” düğmesi doğru dosyayı indirir, GitHub'ın verdiği SHA-256 özetiyle doğrular, yerine koyar ve yeni sürümü açar. Eski sürüm, yenisi açılana kadar çalışır; açılmazsa geri alınır. Kaynaktan çalışırken yalnızca haber verir.

Yeni sürüm yayınlamak için: `package.json` içindeki `version` değerini artır, `npm run release` çalıştır, `release/` içindekileri `v1.2.0` biçiminde bir etiketle GitHub sürümü olarak yayınla.

## Çeviri

Arayüz metinleri kaynakta Türkçe durur. `node scripts/i18n-plugin.mjs` İngilizcesi eksik olanları listeler; karşılığını `src/i18n/en.json` dosyasına ekle.

## Yapı

| Dosya | İş |
|---|---|
| `server/discovery.js` | AI taraması: CLI'lar, açık portlar, masaüstü uygulamaları, modeller |
| `server/cli-catalog.js` | Tanınan abonelik CLI'ları; yeni araç eklemek için buraya bir kayıt ekle |
| `server/services.js` | Ollama, LM Studio, ComfyUI, A1111'i bulma, açma, çökünce yeniden açma, hata teşhisi |
| `server/runners.js` | Her AI türünü çalıştırma |
| `server/platform.js` | Windows / Linux / macOS farkları |
| `server/projects.js` | Çalışma klasörü: sıfırdan / var olan, dosya listesi, AI'a verilen yönerge |
| `server/changes.js` | Ajan öncesi ve sonrası fark, geri alma |
| `server/runs.js` | İşler pencereden bağımsız sürer, bağlantı kopunca kaldığı yerden izlenir |
| `server/history.js` | Uzun sohbetin eski kısmını özetler, limit hatalarını tanır |
| `server/library.js` | Ollama model kitaplığı ve indirme |
| `server/preview.js` | Yalıtılmış canlı önizleme |
| `server/remote.js` | Telefon bağlantısı (port 4390, tek kullanımlık kod, kısıtlı yetki) |
| `server/tray.js`, `server/tray-windows.js`, `server/tray-mac.js` | Üst çubuk / saat yanı ikonu: arka plan durumu, indirmeleri durdurma, tamamen kapatma |
| `server/quick.js`, `server/shot.js` | Her yerden kısayollar, hızlı pencere, ekranın bir yerini seçtirme |
| `server/documents.js`, `server/pdf.js` | Belgelerden metin çıkarma |
| `server/knowledge.js` | Belgelerim: eklenen belgelerde arama, hafıza |
| `server/websearch.js` | İnternet araması |
| `server/limits.js` | Claude ve Antigravity limitlerinin ne kadarı kaldı |
| `server/connectors.js` | Bağlantılar (MCP) ve izin soruları |
| `server/comfy-edit.js` | Boyanan yeri değiştirme ve büyütme için ComfyUI akışları |
| `server/startup.js` | Oturum açılınca başlama, son pencere kapanınca kapanma |
| `server/system.js` | Yedek, kendiliğinden yedek ve tanı raporu |
| `server/update.js` | Yeni sürümü haber verme ve tek tıkla kurma |
| `server/download.js` | Doğrulanmış indirme (araçlar ve güncelleme) |
| `src/utils/theme.ts` | Temalar |
| `src/utils/highlight.ts` | Kod renklendirme |
| `src/i18n/en.json` | İngilizce sözlük |
| `scripts/i18n-plugin.mjs` | Kaynaktaki Türkçe metinleri derlerken çevrilebilir yapar |
| `scripts/build-release.mjs` | Paketleme |

Ortam değişkenleri: `PORT`, `VESPER_DATA_DIR`. Parametreler: `--open`, `--no-open`, `--quick` (seçili yazıyla hızlı pencere), `--shot` (ekranın seçilen yeriyle hızlı pencere).
