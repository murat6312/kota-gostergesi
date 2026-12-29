'use strict';
// Sohbet kayıtlarını okur, her sohbetin haftalık kotadan yediği payı hesaplar.
// Yalnız okur; internete çıkmaz, kota harcamaz.
const fs = require('fs');
const path = require('path');

const SAAT = 36e5;
const GUN = 24 * SAAT;
const HAFTA = 7 * GUN;

// Haftalık kota her salı 04.00'te (Türkiye saati) yenilenir.
const YENILENME = Date.UTC(2026, 11, 29, 1);

// Kotanın bir puanı kaç dolarlık kullanıma denk geliyor (23-26 Aralık 2026 ölçümü; o günlerde
// yılbaşı kampanyası vardı ve kullanım yarım sayılıyordu). Kampanya dışında yarısı kadardır.
const PUAN_DOLAR = 17;
const KAMPANYA = [Date.UTC(2026, 11, 21, 19), Date.UTC(2027, 0, 4)];
const puan = (t, d) => d / (t >= KAMPANYA[0] && t < KAMPANYA[1] ? PUAN_DOLAR : PUAN_DOLAR / 2);

// Milyon parça başına dolar: [girdi, 5 dk yazma, 1 sa yazma, önbellekten okuma, çıktı].
// Kaynak: platform.claude.com/docs/en/about-claude/pricing (26 Aralık 2026).
// Üstteki satır önce denenir; tanınmayan yeni model kendi ailesinin fiyatını alır.
const FIYAT = [
  [/fable-5(-1)?$/, [10, 12.5, 20, 0.25, 50]],
  [/fable|mythos/, [8, 10, 16, 0.2, 40]],
  [/opus-(4|5$)/, [5, 6.25, 10, 0.5, 25]],
  [/sonnet/, [2, 2.5, 4, 0.1, 10]],
  [/haiku-4/, [1, 1.25, 2, 0.1, 5]],
  [/haiku/, [0.1, 0.125, 0.2, 0.01, 0.5]],
  [/./, [4, 5, 8, 0.2, 20]],
];
// Fiyat ya da kayıt biçimi değişince artırılır, eski ara kayıt atılır.
const SURUM = 1;

function dolar(model, u) {
  const p = FIYAT.find(([ad]) => ad.test(model))[1];
  const yazma = u.cache_creation_input_tokens || 0;
  const saatlik = u.cache_creation?.ephemeral_1h_input_tokens || 0;
  const okuma = u.cache_read_input_tokens || 0;
  const girdi = u.input_tokens || 0;
  const tutar =
    (girdi * p[0] + (yazma - saatlik) * p[1] + saatlik * p[2] + okuma * p[3] + (u.output_tokens || 0) * p[4]) / 1e6;
  // Haiku 5.5, 100 bin parçayı aşan istekte 5 kat fiyatlıdır.
  return /haiku-5/.test(model) && girdi + yazma + okuma > 1e5 ? tutar * 5 : tutar;
}

const KULLANIM = Buffer.from('"usage":{');
const YANIT = Buffer.from('"type":"assistant"');
const KULLANICI = Buffer.from('"type":"user"');

// Uzun dosya yolunun yalnız son adı kalır.
function kisalt(metin) {
  const m = metin.replace(/[A-Za-z]:[\\/]\S*[\\/](?=\S)/g, '');
  return m.length <= 60 ? m : m.slice(0, 60).replace(/[\s.,:;]+\S*$/, '') + '…';
}

function satirIsle(satir, dosya) {
  if (!dosya.ilk && satir.length < 1e6 && satir.includes(KULLANICI)) {
    const icerik = JSON.parse(satir).message?.content;
    const metin = typeof icerik === 'string' ? icerik : icerik?.find?.((p) => p.type === 'text')?.text;
    if (metin && !metin.startsWith('<')) dosya.ilk = kisalt(metin.replace(/\s+/g, ' ').trim());
    return;
  }
  if (!satir.includes(KULLANIM) || !satir.includes(YANIT)) return;
  const o = JSON.parse(satir);
  const m = o.message;
  if (o.type !== 'assistant' || !m?.usage || m.model === '<synthetic>') return;
  // Bir yanıt birkaç satıra bölünür; hepsi aynı kimliği taşır, en dolusu sayılır.
  const eski = dosya.yanitlar[m.id];
  const d = dolar(m.model, m.usage);
  if (!eski || d > eski[1]) dosya.yanitlar[m.id] = [eski ? eski[0] : Date.parse(o.timestamp), d];
}

// Kayıt dosyaları yalnız sondan uzar; geçen sefer kalınan yerden devam edilir.
function dosyaOku(yol, boyut, dosya) {
  const fd = fs.openSync(yol, 'r');
  try {
    const iz = (son) => {
      const b = Buffer.alloc(Math.min(64, son));
      fs.readSync(fd, b, 0, b.length, son - b.length);
      return b.toString('base64');
    };
    if (!dosya || dosya.konum > boyut || iz(dosya.konum) !== dosya.iz) dosya = { konum: 0, yanitlar: {} };
    const parca = Buffer.allocUnsafe(8 << 20);
    let yer = dosya.konum;
    let kalan = [];
    for (let n; (n = fs.readSync(fd, parca, 0, parca.length, yer)) > 0; yer += n) {
      let bas = 0;
      for (let son; (son = parca.subarray(0, n).indexOf(10, bas)) >= 0; bas = son + 1) {
        kalan.push(parca.subarray(bas, son));
        const satir = kalan.length > 1 ? Buffer.concat(kalan) : kalan[0];
        kalan = [];
        try {
          satirIsle(satir, dosya);
        } catch {
          // Yarım ya da bozuk satır: atlanır.
        }
        dosya.konum = yer + son + 1;
      }
      if (bas < n) kalan.push(Buffer.from(parca.subarray(bas, n)));
    }
    dosya.iz = iz(dosya.konum);
    dosya.boyut = boyut;
    return dosya;
  } finally {
    fs.closeSync(fd);
  }
}

function kayitlariOku(kok, araKayitYolu, simdi, gercek) {
  let ara;
  try {
    ara = JSON.parse(fs.readFileSync(araKayitYolu, 'utf8'));
  } catch {
    // İlk açılış.
  }
  if (ara?.surum !== SURUM) ara = { surum: SURUM, dosyalar: {} };
  for (const ad of fs.readdirSync(kok, { recursive: true })) {
    if (!ad.endsWith('.jsonl')) continue;
    const yol = path.join(kok, ad);
    const d = fs.statSync(yol);
    if (d.mtimeMs < simdi - HAFTA || ara.dosyalar[ad]?.boyut === d.size) continue;
    ara.dosyalar[ad] = dosyaOku(yol, d.size, ara.dosyalar[ad]);
  }
  for (const dosya of Object.values(ara.dosyalar)) {
    for (const [id, [t]] of Object.entries(dosya.yanitlar)) if (t < simdi - 2 * HAFTA) delete dosya.yanitlar[id];
  }
  ara.olcumler = (ara.olcumler || []).filter((o) => o.t > simdi - 2 * HAFTA);
  if (gercek != null) ara.olcumler.push({ t: simdi, yuzde: gercek });
  fs.writeFileSync(araKayitYolu, JSON.stringify(ara));
  return ara;
}

// Uygulamanın sohbet listesi: kayıt dosyası kimliği -> sohbet.
function sohbetleriOku(kok) {
  const sohbetler = new Map();
  for (const ad of fs.readdirSync(kok, { recursive: true })) {
    if (!/local_[^\\/]*\.json$/.test(ad)) continue;
    try {
      const o = JSON.parse(fs.readFileSync(path.join(kok, ad), 'utf8'));
      sohbetler.set(o.sessionId, o);
    } catch {
      // O anda yazılan dosya: atlanır.
    }
  }
  const dosyadan = new Map();
  for (const s of sohbetler.values()) {
    // Adsız yan sohbet, açıldığı sohbete yazılır.
    const asil = s.title ? s : sohbetler.get(s.forkedFromSessionId) || s;
    const kimlik = { id: asil.sessionId, ad: asil.title, acilis: s.createdAt };
    for (const c of [s.cliSessionId, s.lastAssistantCliSessionId, ...(s.priorCliSessionIds || [])]) {
      if (c && !dosyadan.has(c)) dosyadan.set(c, kimlik);
    }
  }
  return dosyadan;
}

// Dosyaları sohbetlere bağlar. Çatallanan sohbet eski yanıtların kopyasını taşır;
// her yanıt bir kez, en eski sohbete sayılır.
function yanitlariTopla(dosyalar, sohbetler) {
  const hepsi = new Map();
  for (const [ad, dosya] of Object.entries(dosyalar)) {
    const cli = ad.split(/[\\/]/)[1].replace('.jsonl', '');
    const s = sohbetler.get(cli) || { id: cli, ad: dosya.ilk && `Arka plan işi: ${dosya.ilk}`, acilis: Infinity };
    for (const [id, [t, d]] of Object.entries(dosya.yanitlar)) {
      const eski = hepsi.get(id);
      if (!eski || s.acilis < eski.s.acilis) hepsi.set(id, { t, d, s });
    }
  }
  return [...hepsi.values()].map(({ t, d, s }) => ({ t, puan: puan(t, d), s })).sort((a, b) => a.t - b.t);
}

const toplam = (yanitlar, bas, son) => yanitlar.reduce((n, y) => (y.t > bas && y.t <= son ? n + y.puan : n), 0);

// Sayacın bu hafta ne zaman sıfırdan başladığını ve şu an kabaca nerede olduğunu bulur.
// olcumler: bilinen gerçek yüzdeler, [{t, yuzde}]. Son ölçümden sonrası hesapla eklenir.
function kotaDurumu(olcumler, yanitlar, simdi) {
  const haftaBasi = YENILENME + Math.floor((simdi - YENILENME) / HAFTA) * HAFTA;
  let son = olcumler.filter((o) => o.t > haftaBasi && o.t <= simdi).sort((a, b) => a.t - b.t);
  // Hafta ortasında yüzde düştüyse sayaç fazladan sıfırlanmıştır.
  const dusus = son.findLastIndex((o, i) => i > 0 && o.yuzde < son[i - 1].yuzde - 5);
  const oncesi = dusus > 0 ? son[dusus - 1].t : haftaBasi;
  if (dusus > 0) son = son.slice(dusus);

  const ilkOlcum = son[0];
  const sonOlcum = son.at(-1);

  let bas = oncesi;
  if (dusus > 0) {
    // Sıfırlanma anı yazılmıyor: ilk ölçümdeki yüzdeyi dolduracak kadar geri gidilir.
    let gereken = ilkOlcum.yuzde;
    for (const y of yanitlar.filter((y) => y.t > oncesi && y.t <= ilkOlcum.t).reverse()) {
      if ((gereken -= y.puan) < 0) {
        bas = y.t;
        break;
      }
    }
  }
  const dolu = (sonOlcum?.yuzde || 0) + toplam(yanitlar, sonOlcum?.t ?? haftaBasi, simdi);
  // Tahmin tek başına "doldu" demez.
  return { bas, olculdu: !!sonOlcum, dolu: Math.max(sonOlcum?.yuzde || 0, Math.min(99, dolu)), yenilenme: haftaBasi + HAFTA };
}

function sirala(yanitlar, bas) {
  const g = new Map();
  for (const { t, puan, s } of yanitlar) {
    if (t <= bas) continue;
    const y = g.get(s.id) || { ad: s.ad || 'Adsız sohbet', puan: 0, son: 0 };
    y.puan += puan;
    y.son = Math.max(y.son, t);
    g.set(s.id, y);
  }
  return [...g.values()].sort((a, b) => b.puan - a.puan);
}

// Yerel kayıtlar gerçek kotayı açıklamıyorsa fark başka yerden harcanmıştır.
function paylastir(kota, yanitlar, simdi) {
  const [hafta, gun, bes] = [kota.bas, simdi - GUN, simdi - 5 * SAAT].map((bas) => sirala(yanitlar, bas));
  const yerel = hafta.reduce((n, s) => n + s.puan, 0);
  if (yerel > kota.dolu) for (const s of [...hafta, ...gun, ...bes]) s.puan *= kota.dolu / yerel;
  if (kota.dolu - yerel >= 2) {
    hafta.push({ ad: 'Başka yerden (Duette, claude.ai, telefon)', puan: kota.dolu - yerel, son: 0 });
    hafta.sort((a, b) => b.puan - a.puan);
  }
  return { hafta, gun, bes };
}

// gercek: o an okunan gerçek yüzde; yoksa son bilinenden tahmin edilir.
function hesapla({ kayitKok, uygulamaKok, araKayitYolu, gercek, simdi = Date.now() }) {
  const ara = kayitlariOku(kayitKok, araKayitYolu, simdi, gercek);
  const sohbetler = sohbetleriOku(path.join(uygulamaKok, 'claude-code-sessions'));
  const yanitlar = yanitlariTopla(ara.dosyalar, sohbetler);
  const { olcumler } = ara;
  try {
    const g = JSON.parse(fs.readFileSync(path.join(uygulamaKok, 'plan-usage-history.json'), 'utf8'));
    olcumler.push(...g.samples.map((o) => ({ t: o.t, yuzde: o.u.sd })));
  } catch {
    // Ölçüm yoksa yalnız hesapla gidilir.
  }
  const kota = kotaDurumu(olcumler, yanitlar, simdi);
  return { simdi, ...kota, ...paylastir(kota, yanitlar, simdi) };
}

module.exports = { hesapla, dolar, dosyaOku, yanitlariTopla, kotaDurumu, paylastir, sirala };
