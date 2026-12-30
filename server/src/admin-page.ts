/**
 * Owner's admin page (Indonesian, not linked anywhere, noindex). Plain HTML + JS with the wallet's own provider:
 * the server only reads the chain and builds calldata; every change is a transaction the owner signs in Rabby.
 */
export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>CAISSON admin</title>
<style>
  :root { --bg:#f6f5f1; --card:#fff; --ink:#151515; --mute:#6b6b6b; --line:#e3e1da; --acc:#1d5bd8; --warn:#b4471b; --ok:#1d7a46; }
  * { box-sizing:border-box; }
  html { -webkit-tap-highlight-color:transparent; }
  body { margin:0; font:15px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; background:var(--bg); color:var(--ink); }
  main { max-width:860px; margin:0 auto; padding:24px 16px 80px; }
  h1 { font-size:22px; margin:0 0 4px; }
  h2 { font-size:16px; margin:0 0 12px; }
  .sub { color:var(--mute); margin:0 0 20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; margin:0 0 16px; }
  .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin:8px 0; }
  .kv { display:grid; grid-template-columns:200px 1fr; gap:6px 12px; font-size:14px; }
  .kv div:nth-child(odd) { color:var(--mute); }
  input, select { font:inherit; padding:8px 10px; border:1px solid var(--line); border-radius:8px; min-width:0; }
  input[type=number] { width:120px; }
  button { font:inherit; padding:8px 14px; border-radius:8px; border:1px solid var(--ink); background:var(--ink); color:#fff; cursor:pointer; }
  button.ghost { background:transparent; color:var(--ink); }
  button:disabled { opacity:.45; cursor:default; }
  code { font-size:13px; word-break:break-all; }
  .note { font-size:13px; color:var(--mute); }
  .warn { color:var(--warn); }
  .ok { color:var(--ok); }
  #log { white-space:pre-wrap; font-size:13px; }
  @media (max-width:560px) { .kv { grid-template-columns:1fr; } }
</style>
</head>
<body>
<main>
  <h1>CAISSON admin</h1>
  <p class="sub">Halaman khusus pemilik. Setiap perubahan dikirim sebagai transaksi dari dompet admin (Rabby). Server tidak memegang kunci apa pun.</p>

  <div class="card">
    <div class="row"><button id="connect">Sambungkan dompet</button><span id="who" class="note">Belum tersambung</span></div>
    <p class="note" id="ownerNote"></p>
  </div>

  <div class="card">
    <h2>Keadaan sekarang</h2>
    <div class="kv" id="state"><div>Memuat…</div><div></div></div>
  </div>

  <div class="card">
    <h2>Bagian CAISSON dari pajak (untuk koin BARU saja)</h2>
    <p class="note">Maksimal 20% dari pajak. Kenaikan baru berlaku 48 jam setelah dikirim. Penurunan langsung berlaku. Koin yang sudah launch tidak pernah berubah.</p>
    <div class="row"><input type="number" id="share" min="0" max="20" step="0.5" value="0"><span>% dari pajak</span><button data-act="share">Kirim</button><button class="ghost" data-act="cancelShare">Batalkan jadwal kenaikan</button></div>
  </div>

  <div class="card">
    <h2>Launch baru</h2>
    <div class="row"><button data-act="pause">Jeda launch baru</button><button class="ghost" data-act="unpause">Buka lagi</button><span class="note">Trading koin yang sudah ada tidak pernah berhenti.</span></div>
    <h2 style="margin-top:16px">Market cap awal dan batas pembelian pertama (OKB)</h2>
    <p class="note">Sesuaikan bila harga OKB berubah jauh. Hanya untuk launch baru.</p>
    <div class="row">Rendah <input type="number" id="mLow" step="0.1"> OKB · batas beli <input type="number" id="bLow" step="0.1"> OKB</div>
    <div class="row">Tinggi <input type="number" id="mHigh" step="0.1"> OKB · batas beli <input type="number" id="bHigh" step="0.1"> OKB</div>
    <div class="row"><button data-act="quoteOkb">Simpan untuk OKB</button></div>
  </div>

  <div class="card">
    <h2>Pasangan saham</h2>
    <p class="note">Koin baru bisa dipasangkan dengan token saham ini. Nilainya selalu sama dalam dolar (market cap awal $3.000 / $5.000, batas beli pertama $85 / $153); jumlah tokennya dihitung dari harga saham saat tombol ditekan. Tekan "Perbarui" lagi bila harga saham sudah bergeser lebih dari sekitar 10%. Hanya untuk launch baru.</p>
    <div class="row"><button data-act="stocksOn">Aktifkan semua yang belum aktif</button><span class="note">Dompet meminta satu tanda tangan per saham. Berhenti sendiri bila satu dibatalkan.</span></div>
    <div id="stocks"></div>
  </div>

  <div class="card">
    <h2>Harga Boost (OKB)</h2>
    <div class="row">1 jam <input type="number" id="p0" step="0.01"> · 6 jam <input type="number" id="p1" step="0.01"> · 24 jam <input type="number" id="p2" step="0.01"></div>
    <div class="row"><button data-act="plans">Simpan harga (3 transaksi)</button><span class="note">Isi 0 untuk mematikan satu paket.</span></div>
  </div>

  <div class="card">
    <h2>Keeper dan treasury</h2>
    <div class="row">Keeper <input id="keeper" placeholder="0x…" size="44"><button data-act="keeper">Simpan</button></div>
    <div class="row">Treasury <input id="treasury" placeholder="0x…" size="44"><button data-act="treasury">Simpan</button></div>
    <div class="row"><button class="ghost" data-act="claimOkb">Tarik bagian CAISSON (OKB) ke treasury</button><button class="ghost" data-act="claimUsdc">Tarik bagian CAISSON (USDC) ke treasury</button></div>
  </div>

  <div class="card">
    <h2>Sembunyikan koin dari web</h2>
    <p class="note">Hanya menyembunyikan dari situs CAISSON (misalnya gambar tidak pantas). Di blockchain koin tetap ada dan tetap bisa diperdagangkan.</p>
    <div class="row"><input id="hideCoin" placeholder="alamat koin 0x…" size="44"><input id="hideReason" placeholder="alasan singkat" size="24"></div>
    <div class="row"><button id="hideBtn">Sembunyikan</button><button class="ghost" id="showBtn">Tampilkan lagi</button></div>
    <div id="hiddenList" class="note"></div>
  </div>

  <div class="card">
    <h2>Kepemilikan</h2>
    <div class="row"><button class="ghost" data-act="acceptLauncher">Terima kepemilikan launcher</button><button class="ghost" data-act="acceptBoost">Terima kepemilikan Boost</button></div>
    <p class="note">Hanya perlu sekali, bila kontrak di-deploy dari dompet lain lalu diserahkan ke dompet ini.</p>
  </div>

  <div class="card"><h2>Catatan</h2><div id="log" class="note">Siap.</div></div>
</main>
<script>
const $ = (id) => document.getElementById(id);
let account = null, state = null;
const log = (t) => { $('log').textContent = new Date().toLocaleTimeString() + '  ' + t + '\n' + $('log').textContent; };
const eth = () => { if (!window.ethereum) throw new Error('Dompet tidak ditemukan. Buka halaman ini di Chrome yang ada Rabby.'); return window.ethereum; };
const short = (a) => a ? a.slice(0, 6) + '…' + a.slice(-4) : '-';
const okb = (wei) => (Number(BigInt(wei)) / 1e18).toLocaleString('id-ID', { maximumFractionDigits: 4 });

async function load() {
  const r = await fetch('/admin/state');
  state = await r.json();
  const s = state;
  const kv = [
    ['Jaringan', s.network + ' (chain ' + s.chainId + ')'],
    ['Pemilik launcher', s.owner + (s.pendingOwner && s.pendingOwner !== '0x0000000000000000000000000000000000000000' ? '  (menunggu diterima: ' + s.pendingOwner + ')' : '')],
    ['Bagian CAISSON sekarang', (s.platformShareBps / 100) + '% dari pajak'],
    ['Jadwal kenaikan', s.pendingAt ? (s.pendingBps / 100) + '% mulai ' + new Date(s.pendingAt * 1000).toLocaleString('id-ID') : 'tidak ada'],
    ['Launch baru', s.paused ? 'DIJEDA' : 'terbuka'],
    ['Keeper', s.keeper],
    ['Treasury', s.treasury],
    ['OKB: market cap awal', okb(s.okb.mcapLow) + ' / ' + okb(s.okb.mcapHigh) + ' OKB'],
    ['OKB: batas beli pertama', okb(s.okb.firstBuyLow) + ' / ' + okb(s.okb.firstBuyHigh) + ' OKB'],
    ['Boost', s.plans.map((p) => (p.duration / 3600) + ' jam = ' + okb(p.price) + ' OKB').join(' · ')],
    ['Bagian CAISSON belum ditarik', okb(s.platformFees.okb) + ' OKB · ' + (Number(s.platformFees.usdc) / 1e6).toFixed(2) + ' USDC'],
  ];
  $('state').innerHTML = kv.map(([k, v]) => '<div>' + k + '</div><div><code>' + v + '</code></div>').join('');
  $('stocks').innerHTML = (s.stocks || []).map((x) => {
    const now = x.usd ? '$' + x.usd.toFixed(2) : 'harga belum terbaca';
    const set = x.enabled ? 'AKTIF, market cap awal ' + okb(x.mcapLow) + ' / ' + okb(x.mcapHigh) + ' ' + x.symbol + ' (sekarang senilai $' + Math.round(Number(BigInt(x.mcapLow)) / 1e18 * x.usd).toLocaleString('id-ID') + ' / $' + Math.round(Number(BigInt(x.mcapHigh)) / 1e18 * x.usd).toLocaleString('id-ID') + ')' : 'belum aktif';
    const fee = BigInt(x.platformFees) > 0n ? ' <button class="ghost" data-stock="' + x.address + '" data-do="claim">Tarik ' + okb(x.platformFees) + ' ' + x.symbol + '</button>' : '';
    return '<div class="row"><b>' + x.name + '</b> <code>' + x.symbol + '</code> ' + now + ' · ' + set + '</div><div class="row"><button data-stock="' + x.address + '" data-do="on">' + (x.enabled ? 'Perbarui ke harga sekarang' : 'Aktifkan') + '</button>' + (x.enabled ? '<button class="ghost" data-stock="' + x.address + '" data-do="off">Matikan</button>' : '') + fee + '</div>';
  }).join('');
  document.querySelectorAll('button[data-stock]').forEach((b) => b.onclick = () => b.dataset.do === 'claim' ? send('claimPlatformFees', [b.dataset.stock]) : send('setQuoteStock', [b.dataset.stock, b.dataset.do === 'on']));
  $('mLow').value = Number(BigInt(s.okb.mcapLow)) / 1e18; $('mHigh').value = Number(BigInt(s.okb.mcapHigh)) / 1e18;
  $('bLow').value = Number(BigInt(s.okb.firstBuyLow)) / 1e18; $('bHigh').value = Number(BigInt(s.okb.firstBuyHigh)) / 1e18;
  s.plans.forEach((p, i) => { $('p' + i).value = Number(BigInt(p.price)) / 1e18; });
  $('keeper').value = s.keeper; $('treasury').value = s.treasury;
  $('hiddenList').innerHTML = s.hidden.length ? 'Disembunyikan: ' + s.hidden.map((h) => '<code>' + h.coin + '</code> (' + h.reason + ')').join(', ') : 'Belum ada koin yang disembunyikan.';
  ownerNote();
}

function ownerNote() {
  if (!account || !state) return;
  const isOwner = account.toLowerCase() === state.owner.toLowerCase();
  $('ownerNote').innerHTML = isOwner ? '<span class="ok">Dompet ini adalah pemilik launcher.</span>' : '<span class="warn">Dompet ini BUKAN pemilik launcher; transaksi akan ditolak kontrak.</span>';
}

$('connect').onclick = async () => {
  try {
    const [a] = await eth().request({ method: 'eth_requestAccounts' });
    account = a;
    try { await eth().request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xc4' }] }); }
    catch (e) {
      if (e && e.code === 4902) await eth().request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0xc4', chainName: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: ['https://rpc.xlayer.tech'], blockExplorerUrls: ['https://www.oklink.com/xlayer'] }] });
      else throw e;
    }
    $('who').textContent = 'Tersambung: ' + short(a);
    ownerNote();
  } catch (e) { log('Gagal menyambung: ' + (e.message || e)); }
};

async function send(action, args) {
  if (!account) { log('Sambungkan dompet dulu.'); return false; }
  const r = await fetch('/admin/tx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }) });
  const tx = await r.json();
  if (!r.ok) { log('Ditolak: ' + tx.error); return false; }
  try {
    const hash = await eth().request({ method: 'eth_sendTransaction', params: [{ from: account, to: tx.to, data: tx.data, value: '0x0' }] });
    log(tx.label + ' dikirim: ' + hash);
    setTimeout(load, 4000);
    return true;
  } catch (e) { log(tx.label + ' dibatalkan atau gagal: ' + (e.message || e)); return false; }
}

document.querySelectorAll('button[data-act]').forEach((b) => b.onclick = async () => {
  const a = b.dataset.act;
  if (a === 'share') return send('setPlatformShare', [Math.round(Number($('share').value) * 100)]);
  if (a === 'cancelShare') return send('cancelPlatformShare', []);
  if (a === 'pause') return send('setLaunchesPaused', [true]);
  if (a === 'unpause') return send('setLaunchesPaused', [false]);
  if (a === 'quoteOkb') return send('setQuoteOkb', [$('mLow').value, $('mHigh').value, $('bLow').value, $('bHigh').value]);
  if (a === 'stocksOn') { for (const x of state.stocks.filter((x) => !x.enabled)) if (!(await send('setQuoteStock', [x.address, true]))) return; return; }
  if (a === 'plans') { for (const i of [0, 1, 2]) await send('setPlan', [i, $('p' + i).value]); return; }
  if (a === 'keeper') return send('setKeeper', [$('keeper').value.trim()]);
  if (a === 'treasury') return send('setTreasury', [$('treasury').value.trim()]);
  if (a === 'claimOkb') return send('claimPlatformFees', ['okb']);
  if (a === 'claimUsdc') return send('claimPlatformFees', ['usdc']);
  if (a === 'acceptLauncher') return send('acceptLauncher', []);
  if (a === 'acceptBoost') return send('acceptBoost', []);
});

async function moderate(hidden) {
  if (!account) { log('Sambungkan dompet dulu.'); return; }
  const coin = $('hideCoin').value.trim().toLowerCase();
  const reason = $('hideReason').value.trim().slice(0, 80) || (hidden ? 'hidden by admin' : 'shown again');
  const timestamp = Math.floor(Date.now() / 1000);
  const m = await (await fetch('/admin/hide-message?' + new URLSearchParams({ coin, hidden: String(hidden), reason, timestamp: String(timestamp) }))).json();
  if (m.error) { log(m.error); return; }
  try {
    const signature = await eth().request({ method: 'personal_sign', params: [m.message, account] });
    const r = await fetch('/admin/hidden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coin, hidden, reason, timestamp, signature }) });
    const j = await r.json();
    log(r.ok ? (hidden ? 'Disembunyikan: ' : 'Ditampilkan lagi: ') + coin : 'Ditolak: ' + j.error);
    load();
  } catch (e) { log('Tanda tangan dibatalkan: ' + (e.message || e)); }
}
$('hideBtn').onclick = () => moderate(true);
$('showBtn').onclick = () => moderate(false);

load().catch((e) => log('Gagal memuat keadaan: ' + e.message));
</script>
</body>
</html>`;
