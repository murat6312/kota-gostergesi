'use strict';
// Pencereyi açar, hesaplar, sonucu yazar ve biter. Arkada çalışan bir şey kalmaz.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { hesapla } = require('./hesap');

const veri = path.join(__dirname, 'veri');
const sayfa = path.join(veri, 'kota.html');
const kalip = fs.readFileSync(path.join(__dirname, 'pencere.html'), 'utf8');

function yaz(durum) {
  const gecici = sayfa + '.yeni';
  fs.writeFileSync(gecici, kalip.replace('/*DURUM*/ null', () => JSON.stringify(durum).replace(/</g, '\\u003c')));
  // Pencere tam o anda dosyayı okuyorsa kısa süre kilitli kalabilir.
  fs.rmSync(sayfa, { force: true, maxRetries: 20, retryDelay: 50 });
  fs.renameSync(gecici, sayfa);
}

function pencereAc() {
  const adres = pathToFileURL(sayfa).href;
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .map((k) => path.join(k || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((y) => fs.existsSync(y));
  const [komut, ek] = edge ? [edge, [`--app=${adres}`, '--window-size=480,760']] : ['explorer.exe', [adres]];
  spawn(komut, ek, { detached: true, stdio: 'ignore' }).unref();
}

fs.mkdirSync(veri, { recursive: true });
yaz(null);
if (!process.argv.includes('--penceresiz')) pencereAc();
try {
  yaz(
    hesapla({
      kayitKok: path.join(os.homedir(), '.claude', 'projects'),
      uygulamaKok: path.join(process.env.APPDATA, 'Claude'),
      araKayitYolu: path.join(veri, 'ara-kayit.json'),
    }),
  );
} catch (hata) {
  yaz({ hata: String(hata.message || hata) });
  process.exitCode = 1;
}
