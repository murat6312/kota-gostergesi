'use strict';
// Pencereyi açar, hesaplar, sonucu yazar ve biter. Arkada çalışan bir şey kalmaz.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { hesapla, kullanimCoz } = require('./hesap');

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

// Gerçek yüzdeleri Claude Code verir: modele istek göndermez, kota harcamaz.
// skip_behaviors olmadan son yedi günün bütün kayıtlarını tarıyor, bu da dakikalar sürüyor.
function gercekYuzde() {
  return new Promise((bitti) => {
    const komut = 'claude -p --input-format stream-json --output-format stream-json --verbose --no-session-persistence --safe-mode';
    const c = spawn(komut, { cwd: veri, shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const sure = setTimeout(() => {
      spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      bitti(null);
    }, 150_000);
    let cikti = '';
    c.stdout.on('data', (parca) => {
      cikti += parca;
      const gercek = kullanimCoz(cikti);
      if (gercek === undefined) return;
      bitti(gercek);
      c.stdin.end(); // başka istek yok, kendiliğinden kapanır
    });
    c.on('exit', () => {
      clearTimeout(sure);
      bitti(null);
    });
    c.stdin.on('error', () => {});
    c.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'kota', request: { subtype: 'get_usage', skip_behaviors: true } }) + '\n');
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
    yaz({ ...hesap(gercek), rakam: gercek ? 'gercek' : 'tahmin' });
  } catch (hata) {
    yaz({ hata: String(hata.message || hata) });
    process.exitCode = 1;
  }
}
calis();
