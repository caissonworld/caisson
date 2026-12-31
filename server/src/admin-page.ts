/**
 * Admin page (not linked anywhere, noindex). Plain HTML + JS with the wallet's own provider:
 * the server only reads the chain and builds calldata; every change is a transaction the owner signs in Rabby.
 */
export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="en">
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
  <p class="sub">For the launcher owner. Every change is a transaction signed in the admin wallet; the server keeps no keys.</p>

  <div class="card">
    <div class="row"><button id="connect">Connect wallet</button><span id="who" class="note">Not connected</span></div>
    <p class="note" id="ownerNote"></p>
  </div>

  <div class="card">
    <h2>Current state</h2>
    <div class="kv" id="state"><div>Loading…</div><div></div></div>
  </div>

  <div class="card">
    <h2>CAISSON's share of the tax (new coins only)</h2>
    <p class="note">At most 20% of the tax. Increases take effect 48 hours after they are sent, decreases immediately. Launched coins keep their terms.</p>
    <div class="row"><input type="number" id="share" min="0" max="20" step="0.5" value="0"><span>% of the tax</span><button data-act="share">Send</button><button class="ghost" data-act="cancelShare">Cancel scheduled increase</button></div>
  </div>

  <div class="card">
    <h2>New launches</h2>
    <div class="row"><button data-act="pause">Pause new launches</button><button class="ghost" data-act="unpause">Resume</button><span class="note">Coins that exist keep trading.</span></div>
    <h2 style="margin-top:16px">Opening market cap and first-buy limit (OKB)</h2>
    <p class="note">Update when the OKB price has moved far. New launches only.</p>
    <div class="row">Low <input type="number" id="mLow" step="0.1"> OKB · first-buy limit <input type="number" id="bLow" step="0.1"> OKB</div>
    <div class="row">High <input type="number" id="mHigh" step="0.1"> OKB · first-buy limit <input type="number" id="bHigh" step="0.1"> OKB</div>
    <div class="row"><button data-act="quoteOkb">Save for OKB</button></div>
  </div>

  <div class="card">
    <h2>Stock pairs</h2>
    <p class="note">New coins can be priced in these stock tokens. The dollar values are always the same (opening market cap $3,000 / $5,000, first-buy limit $85 / $153); the token amounts are worked out from the stock price when the button is pressed. Press "Update" again when a stock has moved more than about 10%. New launches only.</p>
    <div class="row"><button data-act="stocksOn">Allow all that are off</button><span class="note">The wallet asks for one signature per stock and stops when one is cancelled.</span></div>
    <div id="stocks"></div>
  </div>

  <div class="card">
    <h2>Meme coin pairs</h2>
    <p class="note">New coins can be priced in these meme coins. The dollar values are the same as for stocks ($3,000 / $5,000, first buy up to $85 / $153), worked out from the price when the button is pressed. Meme coins move fast: when a pair says NEEDS AN UPDATE, press "Update to the current price". New launches only.</p>
    <div id="memes"></div>
  </div>

  <div class="card">
    <h2>Boost prices (OKB)</h2>
    <div class="row">1 hour <input type="number" id="p0" step="0.01"> · 6 hours <input type="number" id="p1" step="0.01"> · 24 hours <input type="number" id="p2" step="0.01"></div>
    <div class="row"><button data-act="plans">Save prices (3 transactions)</button><span class="note">0 switches a plan off.</span></div>
  </div>

  <div class="card">
    <h2>Keeper and treasury</h2>
    <div class="row">Keeper <input id="keeper" placeholder="0x…" size="44"><button data-act="keeper">Save</button></div>
    <div class="row">Treasury <input id="treasury" placeholder="0x…" size="44"><button data-act="treasury">Save</button></div>
    <div class="row"><button class="ghost" data-act="claimOkb">Send CAISSON's share (OKB) to the treasury</button><button class="ghost" data-act="claimUsdc">Send CAISSON's share (USDC) to the treasury</button></div>
  </div>

  <div class="card">
    <h2>Hide a coin on the website</h2>
    <p class="note">Hides it on the CAISSON website only, for example because of an offensive picture. The coin still exists on chain and still trades.</p>
    <div class="row"><input id="hideCoin" placeholder="coin address 0x…" size="44"><input id="hideReason" placeholder="short reason" size="24"></div>
    <div class="row"><button id="hideBtn">Hide</button><button class="ghost" id="showBtn">Show again</button></div>
    <div id="hiddenList" class="note"></div>
  </div>

  <div class="card">
    <h2>Ownership</h2>
    <div class="row"><button class="ghost" data-act="acceptLauncher">Accept launcher ownership</button><button class="ghost" data-act="acceptBoost">Accept Boost ownership</button></div>
    <p class="note">Needed once, when another wallet deployed the contracts and handed them over.</p>
  </div>

  <div class="card"><h2>Log</h2><div id="log" class="note">Ready.</div></div>
</main>
<script>
const $ = (id) => document.getElementById(id);
let account = null, state = null;
const log = (t) => { $('log').textContent = new Date().toLocaleTimeString() + '  ' + t + '\n' + $('log').textContent; };
const eth = () => { if (!window.ethereum) throw new Error('No wallet found. Open this page in a browser that has one.'); return window.ethereum; };
const short = (a) => a ? a.slice(0, 6) + '…' + a.slice(-4) : '-';
const okb = (wei) => (Number(BigInt(wei)) / 1e18).toLocaleString('en-US', { maximumFractionDigits: 4 });

async function load() {
  const r = await fetch('/admin/state');
  state = await r.json();
  const s = state;
  const kv = [
    ['Network', s.network + ' (chain ' + s.chainId + ')'],
    ['Launcher owner', s.owner + (s.pendingOwner && s.pendingOwner !== '0x0000000000000000000000000000000000000000' ? '  (waiting for acceptance: ' + s.pendingOwner + ')' : '')],
    ['CAISSON share now', (s.platformShareBps / 100) + '% of the tax'],
    ['Scheduled increase', s.pendingAt ? (s.pendingBps / 100) + '% from ' + new Date(s.pendingAt * 1000).toLocaleString('en-US') : 'none'],
    ['New launches', s.paused ? 'PAUSED' : 'open'],
    ['Keeper', s.keeper],
    ['Treasury', s.treasury],
    ['OKB: opening market cap', okb(s.okb.mcapLow) + ' / ' + okb(s.okb.mcapHigh) + ' OKB'],
    ['OKB: first-buy limit', okb(s.okb.firstBuyLow) + ' / ' + okb(s.okb.firstBuyHigh) + ' OKB'],
    ['Boost', s.plans.map((p) => (p.duration / 3600) + ' h = ' + okb(p.price) + ' OKB').join(' · ')],
    ['CAISSON share not yet sent', okb(s.platformFees.okb) + ' OKB · ' + (Number(s.platformFees.usdc) / 1e6).toFixed(2) + ' USDC'],
  ];
  $('state').innerHTML = kv.map(([k, v]) => '<div>' + k + '</div><div><code>' + v + '</code></div>').join('');
  const pairRow = (x) => {
    const now = x.usd ? '$' + (x.usd >= 1 ? x.usd.toFixed(2) : x.usd.toPrecision(4)) : 'price not read yet';
    const low = Number(BigInt(x.mcapLow)) / 1e18 * x.usd;
    const off = x.enabled && x.usd && (low > s.pairUsd.mcapLow * 1.25 || low < s.pairUsd.mcapLow / 1.25) ? ' <b class="warn">NEEDS AN UPDATE</b>' : '';
    const set = x.enabled ? 'ON, opening market cap ' + okb(x.mcapLow) + ' / ' + okb(x.mcapHigh) + ' ' + x.symbol + ' (worth $' + Math.round(Number(BigInt(x.mcapLow)) / 1e18 * x.usd).toLocaleString('en-US') + ' / $' + Math.round(Number(BigInt(x.mcapHigh)) / 1e18 * x.usd).toLocaleString('en-US') + ')' + off : 'off';
    const fee = BigInt(x.platformFees) > 0n ? ' <button class="ghost" data-stock="' + x.address + '" data-do="claim">Send ' + okb(x.platformFees) + ' ' + x.symbol + '</button>' : '';
    return '<div class="row"><b>' + x.name + '</b> <code>' + x.symbol + '</code> ' + now + ' · ' + set + '</div><div class="row"><button data-stock="' + x.address + '" data-do="on">' + (x.enabled ? 'Update to the current price' : 'Allow') + '</button>' + (x.enabled ? '<button class="ghost" data-stock="' + x.address + '" data-do="off">Close</button>' : '') + fee + '</div>';
  };
  $('stocks').innerHTML = (s.stocks || []).map(pairRow).join('');
  $('memes').innerHTML = (s.memes || []).map(pairRow).join('');
  document.querySelectorAll('button[data-stock]').forEach((b) => b.onclick = () => b.dataset.do === 'claim' ? send('claimPlatformFees', [b.dataset.stock]) : send('setQuoteToken', [b.dataset.stock, b.dataset.do === 'on']));
  $('mLow').value = Number(BigInt(s.okb.mcapLow)) / 1e18; $('mHigh').value = Number(BigInt(s.okb.mcapHigh)) / 1e18;
  $('bLow').value = Number(BigInt(s.okb.firstBuyLow)) / 1e18; $('bHigh').value = Number(BigInt(s.okb.firstBuyHigh)) / 1e18;
  s.plans.forEach((p, i) => { $('p' + i).value = Number(BigInt(p.price)) / 1e18; });
  $('keeper').value = s.keeper; $('treasury').value = s.treasury;
  $('hiddenList').innerHTML = s.hidden.length ? 'Hidden: ' + s.hidden.map((h) => '<code>' + h.coin + '</code> (' + h.reason + ')').join(', ') : 'No hidden coins.';
  ownerNote();
}

function ownerNote() {
  if (!account || !state) return;
  const isOwner = account.toLowerCase() === state.owner.toLowerCase();
  $('ownerNote').innerHTML = isOwner ? '<span class="ok">This wallet owns the launcher.</span>' : '<span class="warn">This wallet does not own the launcher; the contract will refuse its transactions.</span>';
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
    $('who').textContent = 'Connected: ' + short(a);
    ownerNote();
  } catch (e) { log('Could not connect: ' + (e.message || e)); }
};

async function send(action, args) {
  if (!account) { log('Connect a wallet first.'); return false; }
  const r = await fetch('/admin/tx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }) });
  const tx = await r.json();
  if (!r.ok) { log('Refused: ' + tx.error); return false; }
  try {
    const hash = await eth().request({ method: 'eth_sendTransaction', params: [{ from: account, to: tx.to, data: tx.data, value: '0x0' }] });
    log(tx.label + ' sent: ' + hash);
    setTimeout(load, 4000);
    return true;
  } catch (e) { log(tx.label + ' was cancelled or failed: ' + (e.message || e)); return false; }
}

document.querySelectorAll('button[data-act]').forEach((b) => b.onclick = async () => {
  const a = b.dataset.act;
  if (a === 'share') return send('setPlatformShare', [Math.round(Number($('share').value) * 100)]);
  if (a === 'cancelShare') return send('cancelPlatformShare', []);
  if (a === 'pause') return send('setLaunchesPaused', [true]);
  if (a === 'unpause') return send('setLaunchesPaused', [false]);
  if (a === 'quoteOkb') return send('setQuoteOkb', [$('mLow').value, $('mHigh').value, $('bLow').value, $('bHigh').value]);
  if (a === 'stocksOn') { for (const x of state.stocks.filter((x) => !x.enabled)) if (!(await send('setQuoteToken', [x.address, true]))) return; return; }
  if (a === 'plans') { for (const i of [0, 1, 2]) await send('setPlan', [i, $('p' + i).value]); return; }
  if (a === 'keeper') return send('setKeeper', [$('keeper').value.trim()]);
  if (a === 'treasury') return send('setTreasury', [$('treasury').value.trim()]);
  if (a === 'claimOkb') return send('claimPlatformFees', ['okb']);
  if (a === 'claimUsdc') return send('claimPlatformFees', ['usdc']);
  if (a === 'acceptLauncher') return send('acceptLauncher', []);
  if (a === 'acceptBoost') return send('acceptBoost', []);
});

async function moderate(hidden) {
  if (!account) { log('Connect a wallet first.'); return; }
  const coin = $('hideCoin').value.trim().toLowerCase();
  const reason = $('hideReason').value.trim().slice(0, 80) || (hidden ? 'hidden by admin' : 'shown again');
  const timestamp = Math.floor(Date.now() / 1000);
  const m = await (await fetch('/admin/hide-message?' + new URLSearchParams({ coin, hidden: String(hidden), reason, timestamp: String(timestamp) }))).json();
  if (m.error) { log(m.error); return; }
  try {
    const signature = await eth().request({ method: 'personal_sign', params: [m.message, account] });
    const r = await fetch('/admin/hidden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coin, hidden, reason, timestamp, signature }) });
    const j = await r.json();
    log(r.ok ? (hidden ? 'Hidden: ' : 'Shown again: ') + coin : 'Refused: ' + j.error);
    load();
  } catch (e) { log('Signature cancelled: ' + (e.message || e)); }
}
$('hideBtn').onclick = () => moderate(true);
$('showBtn').onclick = () => moderate(false);

load().catch((e) => log('Could not load the state: ' + e.message));
</script>
</body>
</html>`;
