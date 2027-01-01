'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { dolar, dosyaOku, yanitlariTopla, kotaDurumu, gunDurumu, besDurumu, paylastir, sirala, kullanimCoz } = require('../hesap');

const SAAT = 36e5;
const SALI = Date.UTC(2026, 11, 22, 1); // haftanın yenilendiği an
const s = (id, acilis = 0) => ({ id, ad: id, acilis });
const yanit = (saat, puan, sohbet = s('a')) => ({ t: SALI + saat * SAAT, puan, s: sohbet });
const olcum = (saat, yuzde) => ({ t: SALI + saat * SAAT, yuzde });
const satir = (id, cikti, t = '2026-12-25T10:00:00Z') =>
  JSON.stringify({
    type: 'assistant',
    timestamp: t,
    message: { id, model: 'claude-opus-5-6', usage: { input_tokens: 0, output_tokens: cikti } },
  }) + '\n';

test('fiyat: önbellek türleri ayrı ücretlenir, yeni model ailesinin fiyatını alır', () => {
  const u = {
    input_tokens: 1e6,
    output_tokens: 1e6,
    cache_read_input_tokens: 1e6,
    cache_creation_input_tokens: 2e6,
    cache_creation: { ephemeral_1h_input_tokens: 1e6 },
  };
  assert.equal(dolar('claude-opus-5-6', u).toFixed(2), '37.20');
  assert.equal(dolar('claude-sonnet-9', { output_tokens: 1e6 }), 10);
  assert.equal(dolar('claude-fable-5-2', { output_tokens: 1e6 }), 40);
  assert.equal(dolar('claude-fable-5-1', { output_tokens: 1e6 }), 50);
  assert.equal(dolar('claude-haiku-5-5', { input_tokens: 2e5 }).toFixed(3), '0.100');
});

test('okuma: aynı yanıt bir kez sayılır, dosya uzayınca kaldığı yerden sürer', () => {
  const yol = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kota-')), 'x.jsonl');
  fs.writeFileSync(yol, satir('m1', 10) + satir('m1', 1000) + satir('m2', 1000).slice(0, 40));
  let d = dosyaOku(yol, fs.statSync(yol).size);
  assert.deepEqual(Object.keys(d.yanitlar), ['m1']);
  assert.equal(d.yanitlar.m1[1], 0.02);
  fs.writeFileSync(yol, satir('m1', 10) + satir('m1', 1000) + satir('m2', 1000) + satir('m3', 1000));
  d = dosyaOku(yol, fs.statSync(yol).size, d);
  assert.deepEqual(Object.keys(d.yanitlar), ['m1', 'm2', 'm3']);
  // Baştan yazılan dosya baştan okunur.
  fs.writeFileSync(yol, satir('n1', 5) + satir('n2', 5) + satir('n3', 5) + satir('n4', 5) + satir('n5', 5));
  d = dosyaOku(yol, fs.statSync(yol).size, d);
  assert.deepEqual(Object.keys(d.yanitlar), ['n1', 'n2', 'n3', 'n4', 'n5']);
});

test('çatallanan sohbetin kopyası eski sohbete bir kez yazılır', () => {
  const dosyalar = {
    'p/yeni.jsonl': { yanitlar: { m1: [1, 5], m2: [2, 5] } },
    'p/eski/subagents/agent-1.jsonl': { yanitlar: { m1: [1, 5] } },
  };
  const y = yanitlariTopla(dosyalar, new Map([['eski', s('eski', 1)], ['yeni', s('yeni', 2)]]));
  assert.deepEqual(y.map((o) => o.s.id), ['eski', 'yeni']);

  // Kampanyada kullanım yarım sayılır.
  const u = { 'p/a.jsonl': { yanitlar: { k: [Date.UTC(2026, 11, 29), 34], n: [Date.UTC(2027, 0, 10), 34] } } };
  assert.deepEqual(yanitlariTopla(u, new Map()).map((o) => o.puan), [1, 2]);
});

test('kota: sıradan haftada salıdan başlar, son ölçümden sonrası eklenir', () => {
  const y = [yanit(-5, 99), yanit(2, 10), yanit(30, 10)];
  const k = kotaDurumu([olcum(-1, 90), olcum(3, 10)], y, SALI + 40 * SAAT);
  assert.equal(k.bas, SALI);
  assert.equal(Math.round(k.dolu), 20);
  assert.equal(k.yenilenme, SALI + 168 * SAAT);
  assert.equal(k.olculdu, true);
  assert.equal(kotaDurumu([olcum(-1, 90)], y, SALI + 40 * SAAT).olculdu, false);
});

test('kota: hafta ortasında fazladan sıfırlanınca o andan başlar', () => {
  const y = [yanit(5, 60), yanit(50, 10), yanit(51, 9), yanit(52, 1)];
  const k = kotaDurumu([olcum(10, 60), olcum(49, 99), olcum(53, 10)], y, SALI + 54 * SAAT);
  assert.equal(k.bas, SALI + 50 * SAAT);
  assert.equal(Math.round(k.dolu), 10);
});

test('sıralama: çoktan aza, aralık dışı sayılmaz', () => {
  const y = [yanit(1, 10, s('a')), yanit(5, 2, s('a')), yanit(6, 3, s('b'))];
  assert.deepEqual(sirala(y, SALI + 4 * SAAT).map((o) => [o.ad, o.puan]), [['b', 3], ['a', 2]]);
});

test('paylaştırma: yerelde kaydı olmayan harcama ayrı satır olur', () => {
  const y = [yanit(1, 4, s('a')), yanit(2, 3, s('b'))];
  const hafta = paylastir({ bas: SALI, dolu: 19 }, y);
  assert.deepEqual(hafta.map((o) => o.puan), [12, 4, 3]);
  assert.match(hafta[0].ad, /^Başka yerden/);
});

test('paylaştırma: hesap gerçek kotayı aşarsa paylar ona sığdırılır', () => {
  const y = [yanit(1, 8, s('a')), yanit(2, 4, s('b'))];
  assert.deepEqual(paylastir({ bas: SALI, dolu: 6 }, y).map((o) => o.puan), [4, 2]);
  assert.deepEqual(paylastir({ bas: SALI, dolu: 60 }, y, 10).map((o) => o.puan), [40, 20]);
});

test('24 saat: hafta bugün başladıysa başka yerden harcananın tamamı sayılır', () => {
  const y = [yanit(-2, 1), yanit(1, 5)];
  const kota = { bas: SALI, dolu: 20, olculdu: true };
  // Sıfırlanmadan önceki 1 puan + bu haftanın 20 puanı.
  assert.equal(gunDurumu(kota, [olcum(10, 20)], y, SALI + 10 * SAAT).dolu, 21);
});

test('24 saat: hafta eskiyse yalnız son günde harcanan sayılır', () => {
  const y = [yanit(1, 5), yanit(60, 5)];
  const kota = { bas: SALI, dolu: 40, olculdu: true };
  // Dışarıda 24. saatte 15, 72. saatte 30 puan: aradaki 48. saatte 22,5.
  const g = gunDurumu(kota, [olcum(24, 20), olcum(72, 40)], y, SALI + 72 * SAAT);
  assert.equal(g.bas, SALI + 48 * SAAT);
  assert.equal(g.dolu, 5 + 7.5);
});

test('5 saat: açık pencerenin başı ve gerçek yüzdesi kullanılır', () => {
  const simdi = SALI + 10 * SAAT;
  const acik = { ...olcum(9, 20), bes: 40, bitis: SALI + 12 * SAAT };
  const b = besDurumu([acik], [yanit(8, 3), yanit(9.5, 6)], simdi);
  assert.equal(b.bas, SALI + 7 * SAAT);
  assert.equal(Math.round(b.dolu), 60);
  assert.equal(b.yenilenme, acik.bitis);
  // Bitmiş pencerenin yüzdesi taşınmaz.
  assert.equal(besDurumu([acik], [], SALI + 13 * SAAT).olculdu, false);
  // Şimdi okundu, açık pencere yok.
  assert.deepEqual(besDurumu([{ ...olcum(10, 20), bes: 0 }], [yanit(6, 3)], simdi), { bas: simdi, dolu: 0, olculdu: true });
});

test('kota: plan yükseltilince eski planın %100 ölçümü taşınmaz', () => {
  const y = [yanit(10, 50), yanit(41, 5), yanit(60, 5)];
  const k = kotaDurumu([olcum(40, 100), olcum(61, 30)], y, SALI + 62 * SAAT);
  assert.equal(k.bas, SALI + 40 * SAAT);
  assert.equal(k.dolu, 30);
});

test('gerçek yüzde: get_usage yanıtı', () => {
  const yaz = (response) => '{"type":"system"}\n' + JSON.stringify({ type: 'control_response', response }) + '\n';
  const metin = yaz({ subtype: 'success', response: { rate_limits: {
    five_hour: { utilization: 24, utilization_precise: 23.2, resets_at: '2027-01-01T01:20:00+00:00' },
    seven_day: { utilization: 59, utilization_precise: 58.9 },
  } } });
  assert.deepEqual(kullanimCoz(metin), { yuzde: 58.9, bes: 23.2, bitis: Date.UTC(2027, 0, 1, 1, 20) });
  assert.equal(kullanimCoz(metin.slice(0, 120)), undefined);
  assert.equal(kullanimCoz(''), undefined);
  // Açık 5 saatlik pencere yok.
  assert.deepEqual(kullanimCoz(yaz({ response: { rate_limits: { five_hour: null, seven_day: { utilization: 7 } } } })), { yuzde: 7, bes: 0 });
  assert.equal(kullanimCoz(yaz({ subtype: 'error', error: 'x' })), null);
});
