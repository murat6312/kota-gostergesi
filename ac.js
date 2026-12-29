'use strict';
// Pencereyi açar, hesaplar, sonucu yazar ve biter. Arkada çalışan bir şey kalmaz.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec, spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { hesapla } = require('./hesap');

const veri = path.join(__dirname, 'veri');
const sonuc = path.join(veri, 'durum.js');

// Sayfa bu dosya ortaya çıkana kadar bekler; yarım hâli görünmesin diye adı en son konur.
function yaz(durum) {
  fs.writeFileSync(sonuc + '.yeni', `goster(${JSON.stringify(durum)});\n`);
  fs.renameSync(sonuc + '.yeni', sonuc);
}

function pencereAc() {
  const adres = pathToFileURL(path.join(__dirname, 'pencere.html')).href;
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .map((k) => path.join(k || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((y) => fs.existsSync(y));
  const [komut, ek] = edge ? [edge, [`--app=${adres}`, '--window-size=480,760']] : ['explorer.exe', [adres]];
  spawn(komut, ek, { detached: true, stdio: 'ignore' }).unref();
}

// Gerçek yüzdeyi Claude'un kendi /usage komutu verir: modele istek göndermez, kota harcamaz.
// Bütün kayıtları taradığı için bir dakika kadar sürer.
function gercekYuzde() {
  return new Promise((bitti) => {
    const komut = 'claude -p "/usage" --no-session-persistence --safe-mode';
    exec(komut, { cwd: veri, timeout: 150_000, windowsHide: true }, (hata, cikti) => {
      const m = /Current week \(all models\): (\d+)% used/.exec(cikti || '');
      bitti(m ? Number(m[1]) : null);
    });
  });
}

const hesap = (gercek) =>
  hesapla({
    kayitKok: path.join(os.homedir(), '.claude', 'projects'),
    uygulamaKok: path.join(process.env.APPDATA, 'Claude'),
    araKayitYolu: path.join(veri, 'ara-kayit.json'),
    gercek,
  });

async function calis() {
  fs.mkdirSync(veri, { recursive: true });
  fs.rmSync(sonuc, { force: true });
  if (!process.argv.includes('--penceresiz')) pencereAc();
  try {
    // Önce bilinenle hemen göster, gerçek yüzde gelince düzelt.
    const okuma = gercekYuzde();
    yaz({ ...hesap(), rakam: 'bekleniyor' });
    const gercek = await okuma;
    yaz({ ...hesap(gercek), rakam: gercek == null ? 'tahmin' : 'gercek' });
  } catch (hata) {
    yaz({ hata: String(hata.message || hata) });
    process.exitCode = 1;
  }
}
calis();
