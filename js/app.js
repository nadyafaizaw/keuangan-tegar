/* Keuangan Tegar — aplikasi PWA (tanpa library tambahan). */
(() => {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const WARNA = ['#3b82f6', '#14b8a6', '#ec4899', '#8b5cf6', '#f59e0b', '#06b6d4', '#f43f5e', '#84cc16', '#64748b'];
  const JENIS = { pengeluaran: 'Pengeluaran', pemasukan: 'Pemasukan' };

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ribuan = (n) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const rp = (n) => (n < 0 ? '-' : '') + 'Rp ' + ribuan(n);

  /* ---------- Penyimpanan lokal (aman bila diblokir) ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } },
    json(k, d) { try { return JSON.parse(store.get(k, '')) || d; } catch (e) { return d; } }
  };

  /* ---------- Tanggal ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
  const fmtTgl = (s) => { const d = parse(s); return d.getDate() + ' ' + BULAN[d.getMonth()] + ' ' + d.getFullYear(); };
  const fmtPendek = (s) => { const d = parse(s); return HARI[d.getDay()] + ', ' + d.getDate() + ' ' + BULAN[d.getMonth()]; };
  const fmtRange = (r) => {
    if (r.from === r.to) return fmtTgl(r.from);
    const a = parse(r.from), b = parse(r.to);
    const kiri = a.getDate() + (a.getMonth() !== b.getMonth() || a.getFullYear() !== b.getFullYear() ? ' ' + BULAN[a.getMonth()] : '') + (a.getFullYear() !== b.getFullYear() ? ' ' + a.getFullYear() : '');
    return kiri + ' – ' + b.getDate() + ' ' + BULAN[b.getMonth()] + ' ' + b.getFullYear();
  };
  const newId = () => {
    try { return crypto.randomUUID().replace(/-/g, '').slice(0, 10); } catch (e) { return Math.random().toString(36).slice(2, 12); }
  };

  /* ---------- State ---------- */
  const t0 = today();
  const state = {
    pin: store.get('kk_pin', ''),
    tx: [],
    cats: [],
    pending: store.json('kk_pending', []),
    tab: 'beranda',
    mode: 'month',
    custom: { from: ymd(new Date(t0.getFullYear(), t0.getMonth(), 1)), to: ymd(t0) },
    filter: { q: '', jenis: '', cat: '', from: '', to: '' },
    histLimit: 60,
    rekapLimit: 12,
    chartJenis: 'pengeluaran',
    trendMode: 'harian',
    loading: false,
    loaded: false,
    online: true,
    installEvt: null
  };

  const cached = store.json('kk_cache', null);
  if (cached && cached.tx) { state.tx = cached.tx; state.cats = cached.cats || []; state.loaded = true; }

  const saveCache = () => store.set('kk_cache', JSON.stringify({ tx: state.tx, cats: state.cats }));
  const savePending = () => store.set('kk_pending', JSON.stringify(state.pending));

  /* ---------- API ---------- */
  async function api(action, payload) {
    if (!CFG.API_URL) throw Object.assign(new Error('Alamat API belum diisi di js/config.js'), { code: 'CONFIG' });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(CFG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // menghindari preflight CORS
        body: JSON.stringify(Object.assign({ action: action, pin: state.pin }, payload || {})),
        signal: ctl.signal
      });
      let data;
      try { data = await res.json(); } catch (e) { throw Object.assign(new Error('Balasan server tidak dikenali. Pastikan deployment Apps Script benar.'), { code: 'BAD' }); }
      if (!data.ok) throw Object.assign(new Error(data.error || 'Terjadi kesalahan.'), { code: data.code || 'SERVER' });
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('Koneksi terlalu lama. Coba lagi.'), { code: 'NET' });
      if (e instanceof TypeError) throw Object.assign(new Error('Tidak ada koneksi internet.'), { code: 'NET' });
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  const isNet = (e) => e && e.code === 'NET';

  /* ---------- Data turunan ---------- */
  const semua = () => {
    const ids = new Set(state.tx.map((t) => t.id));
    const p = state.pending.filter((t) => !ids.has(t.id)).map((t) => Object.assign({}, t, { pending: true }));
    return state.tx.concat(p).sort((a, b) => (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (b.dibuat || 0) - (a.dibuat || 0)));
  };
  const catsOf = (jenis) => {
    const pakai = {};
    state.tx.forEach((t) => { if (t.jenis === jenis) pakai[t.kategori] = (pakai[t.kategori] || 0) + 1; });
    return state.cats.filter((c) => c.jenis === jenis).sort((a, b) => (pakai[b.nama] || 0) - (pakai[a.nama] || 0));
  };
  const ikon = (t) => {
    const c = state.cats.find((x) => x.jenis === t.jenis && x.nama === t.kategori);
    return c ? c.ikon : t.jenis === 'pemasukan' ? '💰' : '📦';
  };
  const sum = (list, jenis) => list.reduce((a, t) => a + (t.jenis === jenis ? t.nominal : 0), 0);

  function getRange() {
    const t = today();
    if (state.mode === 'all') {
      const ds = semua().map((x) => x.tanggal).sort();
      const hariIni = ymd(t);
      const awal = ds.length && ds[0] < hariIni ? ds[0] : hariIni;
      const akhir = ds.length && ds[ds.length - 1] > hariIni ? ds[ds.length - 1] : hariIni;
      return { from: awal, to: akhir };
    }
    if (state.mode === 'today') return { from: ymd(t), to: ymd(t) };
    if (state.mode === 'week') { const s = addDays(t, -((t.getDay() + 6) % 7)); return { from: ymd(s), to: ymd(addDays(s, 6)) }; }
    if (state.mode === 'month') return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0)) };
    return { from: state.custom.from, to: state.custom.to };
  }
  function prevRange(r) {
    if (state.mode === 'all') return null;
    const f = parse(r.from);
    if (state.mode === 'month') return { from: ymd(new Date(f.getFullYear(), f.getMonth() - 1, 1)), to: ymd(new Date(f.getFullYear(), f.getMonth(), 0)) };
    const len = Math.round((parse(r.to) - f) / 864e5) + 1;
    return { from: ymd(addDays(f, -len)), to: ymd(addDays(f, -1)) };
  }
  const prevLabel = () => ({ today: 'kemarin', week: 'minggu lalu', month: 'bulan lalu' }[state.mode] || 'periode sebelumnya');
  const inRange = (r) => semua().filter((t) => t.tanggal >= r.from && t.tanggal <= r.to);
  const pctChange = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);

  /* ---------- Toast & konfirmasi ---------- */
  function toast(msg, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'ok');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }
  function konfirmasi(judul, pesanHtml, okText) {
    return new Promise((resolve) => {
      const el = $('#confirm');
      el.innerHTML = '<div class="scrim"></div><div class="dlg" role="alertdialog" aria-modal="true"><h3>' + esc(judul) + '</h3><p>' + pesanHtml +
        '</p><div class="actions"><button class="btn" data-c="0">Batal</button><button class="btn danger-fill" data-c="1">' + esc(okText) + '</button></div></div>';
      el.classList.add('on');
      el.onclick = (e) => {
        const b = e.target.closest('[data-c]');
        if (!b && !e.target.classList.contains('scrim')) return;
        el.classList.remove('on'); el.innerHTML = ''; el.onclick = null;
        resolve(!!b && b.dataset.c === '1');
      };
    });
  }

  /* ---------- Muat data ---------- */
  function onAuthError(e) {
    if (e.code === 'PIN' || e.code === 'LOCK') {
      state.pin = ''; store.del('kk_pin');
      showLogin(e.message);
      return true;
    }
    return false;
  }

  async function load() {
    if (state.loading) return;
    state.loading = true; setBusy(true);
    try {
      const d = await api('list');
      state.tx = d.transaksi; state.cats = d.kategori; state.loaded = true; state.online = true;
      saveCache();
      await flushPending();
      banner('');
    } catch (e) {
      if (!onAuthError(e)) {
        if (isNet(e)) { state.online = false; banner(state.loaded ? 'Mode offline: menampilkan data terakhir yang tersimpan di HP.' : e.message); }
        else { banner(e.message); }
      }
    } finally {
      state.loading = false; setBusy(false); render();
    }
  }

  async function flushPending() {
    if (!state.pending.length) return;
    const sisa = [];
    let ok = 0;
    for (const p of state.pending) {
      try { const r = await api('add', { transaksi: p }); upsert(r.transaksi); ok++; }
      catch (e) { if (isNet(e)) sisa.push(p); else toast('Satu transaksi tertunda ditolak: ' + e.message, 'err'); }
    }
    state.pending = sisa; savePending(); saveCache();
    if (ok) toast(ok + ' transaksi tertunda berhasil dikirim', 'ok');
  }

  function upsert(t) {
    const i = state.tx.findIndex((x) => x.id === t.id);
    if (i >= 0) state.tx[i] = t; else state.tx.push(t);
    state.pending = state.pending.filter((p) => p.id !== t.id); savePending();
  }

  function setBusy(b) { const el = $('#btn-refresh'); if (el) el.classList.toggle('spin', b); }
  function banner(msg) { const el = $('#banner'); el.hidden = !msg; el.textContent = msg || ''; }

  /* ---------- Tampilan: util ---------- */
  function txRow(t) {
    const sub = (t.catatan ? esc(t.catatan) : fmtPendek(t.tanggal)) + (t.pending ? ' · ⏳ menunggu dikirim' : '');
    return '<button class="tx" data-act="edit" data-id="' + esc(t.id) + '" data-j="' + t.jenis + '">' +
      '<span class="ico ' + t.jenis + '">' + esc(ikon(t)) + '</span>' +
      '<span class="tx-m"><b>' + esc(t.kategori) + '</b><small>' + sub + '</small></span>' +
      '<span class="amt ' + t.jenis + '">' + (t.jenis === 'pemasukan' ? '+' : '−') + rp(t.nominal) + '</span></button>';
  }
  const kosong = (em, judul, teks, tombol) =>
    '<div class="empty"><div class="em">' + em + '</div><h3>' + judul + '</h3><p>' + teks + '</p>' + (tombol ? '<button class="btn primary" data-act="add">+ Tambah Transaksi</button>' : '') + '</div>';
  const skeleton = () => !state.loading ? '<div class="card">' + kosong('📡', 'Data belum bisa dimuat', 'Periksa koneksi internet, lalu tekan tombol segarkan di kanan atas.', false) + '</div>' : '<div class="sk" style="height:150px"></div><div class="minis"><div class="sk" style="height:78px;margin:0"></div><div class="sk" style="height:78px;margin:0"></div></div><div class="sk" style="height:200px"></div>';

  function periodeUI() {
    const opsi = [['today', 'Hari ini'], ['week', 'Minggu ini'], ['month', 'Bulan ini'], ['all', 'Semua'], ['custom', 'Kustom']];
    return '<div class="chips" role="tablist">' + opsi.map((o) => '<button class="chip' + (state.mode === o[0] ? ' on' : '') + '" role="tab" data-act="mode" data-v="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>' +
      (state.mode === 'custom' ? '<div class="daterow"><label>Dari<input type="date" id="c-from" value="' + state.custom.from + '"></label><label>Sampai<input type="date" id="c-to" value="' + state.custom.to + '"></label></div>' : '');
  }

  /* ---------- Akumulasi seluruh transaksi ---------- */
  function akumulasiCard() {
    const all = semua();
    if (!all.length) return '';
    const inc = sum(all, 'pemasukan'), exp = sum(all, 'pengeluaran'), saldo = inc - exp;
    const awal = all.reduce((a, t) => (t.tanggal < a ? t.tanggal : a), all[0].tanggal);
    return '<div class="card"><h3>Akumulasi semua transaksi · sejak ' + fmtTgl(awal) + '</h3>' +
      '<div class="akum-saldo ' + (saldo < 0 ? 'neg' : 'pos') + '">' + rp(saldo) + '</div>' +
      '<small class="sub">Selisih keseluruhan (pemasukan − pengeluaran)</small>' +
      '<div class="akum-row"><div><small>Total pemasukan</small><strong class="pos">' + rp(inc) + '</strong></div>' +
      '<div><small>Total pengeluaran</small><strong class="neg">' + rp(exp) + '</strong></div></div>' +
      '<p class="sub" style="margin-top:10px">' + all.length + ' transaksi · <button class="link" data-act="mode" data-v="all" style="min-height:0">Lihat dashboard akumulasi</button> · <button class="link" data-act="tab" data-v="grafik" style="min-height:0">Rekap per bulan</button></p></div>';
  }

  function rekapBulanan() {
    const all = semua();
    if (!all.length) return [];
    const peta = {};
    all.forEach((t) => {
      const k = t.tanggal.slice(0, 7);
      const b = peta[k] || (peta[k] = { inc: 0, exp: 0 });
      b[t.jenis === 'pemasukan' ? 'inc' : 'exp'] += t.nominal;
    });
    const keys = Object.keys(peta).sort();
    const nowK = ymd(today()).slice(0, 7);
    const akhir = keys[keys.length - 1] > nowK ? keys[keys.length - 1] : nowK;
    let y = Number(keys[0].slice(0, 4)), m = Number(keys[0].slice(5, 7));
    const out = [];
    let saldo = 0;
    for (let guard = 0; guard < 600; guard++) {
      const k = y + '-' + pad(m);
      const b = peta[k] || { inc: 0, exp: 0 };
      saldo += b.inc - b.exp;
      out.push({ k: k, label: BULAN[m - 1] + ' ' + y, inc: b.inc, exp: b.exp, saldo: saldo });
      if (k >= akhir) break;
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  function saldoSvg(rows) {
    const W = 340, H = 150, px = 14, pt = 10, pb = 22, n = rows.length;
    const vals = rows.map((r) => r.saldo);
    const lo = Math.min(0, ...vals);
    let hi = Math.max(0, ...vals);
    if (hi === lo) hi = lo + 1;
    const X = (i) => (n === 1 ? W / 2 : px + (i / (n - 1)) * (W - 2 * px));
    const Y = (v) => pt + ((hi - v) / (hi - lo)) * (H - pt - pb);
    const pts = rows.map((r, i) => [X(i), Y(r.saldo)]);
    const garis = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    const z = Y(0).toFixed(1);
    const area = n > 1 ? garis + ' L' + pts[n - 1][0].toFixed(1) + ' ' + z + ' L' + pts[0][0].toFixed(1) + ' ' + z + ' Z' : '';
    const step = Math.max(1, Math.ceil(n / 6));
    let g = '<defs><linearGradient id="gL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#14b8a6"/></linearGradient>' +
      '<linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6" stop-opacity=".22"/><stop offset="1" stop-color="#14b8a6" stop-opacity="0"/></linearGradient></defs>';
    g += '<line x1="0" x2="' + W + '" y1="' + z + '" y2="' + z + '" stroke="#cbd5e1" stroke-dasharray="4 4"/>';
    if (area) g += '<path d="' + area + '" fill="url(#gA)"/><path d="' + garis + '" fill="none" stroke="url(#gL)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
    pts.forEach((q, i) => {
      if (n <= 24 || i === n - 1) g += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + (i === n - 1 ? 4 : 3) + '" fill="#fff" stroke="#3b82f6" stroke-width="2"><title>' + esc(rows[i].label) + ' — saldo ' + rp(rows[i].saldo) + '</title></circle>';
    });
    rows.forEach((r, i) => {
      if ((n - 1 - i) % step === 0) g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" font-size="9.5" text-anchor="' + (n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '" fill="#94a3b8">' + esc(r.label) + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Grafik saldo kumulatif per bulan">' + g + '</svg>';
  }

  const kk = (n) => (n < 0 ? '-' : '') + ribuan(n);

  function rekapCard() {
    const rows = rekapBulanan();
    if (!rows.length) return '';
    const akhir = rows[rows.length - 1];
    const tampil = rows.slice().reverse().slice(0, state.rekapLimit);
    return '<div class="card"><h3>Akumulasi per bulan · seluruh transaksi</h3>' +
      '<div class="akum-saldo ' + (akhir.saldo < 0 ? 'neg' : 'pos') + '">' + rp(akhir.saldo) + '</div>' +
      '<small class="sub">Saldo kumulatif sampai ' + esc(akhir.label) + '</small>' +
      '<div class="chart" style="margin-top:8px">' + saldoSvg(rows) + '</div>' +
      '<div class="rk rk-h"><span>Bulan</span><span>Masuk</span><span>Keluar</span><span>Saldo</span></div>' +
      tampil.map((r) => '<div class="rk"><span>' + esc(r.label) + '</span><span class="pos">' + (r.inc ? kk(r.inc) : '–') + '</span><span class="neg">' + (r.exp ? kk(r.exp) : '–') + '</span><b class="' + (r.saldo < 0 ? 'neg' : 'pos') + '">' + kk(r.saldo) + '</b></div>').join('') +
      '<p class="sub" style="margin-top:8px">Angka dalam Rupiah. Saldo = total pemasukan dikurangi total pengeluaran sejak bulan pertama.</p>' +
      (rows.length > state.rekapLimit ? '<button class="btn block" data-act="morerk" style="margin-top:10px">Tampilkan bulan sebelumnya</button>' : '') + '</div>';
  }

  /* ---------- Tampilan: Beranda ---------- */
  function viewBeranda() {
    if (!state.loaded) return skeleton();
    const r = getRange(), pr = prevRange(r);
    const cur = inRange(r), prev = pr ? inRange(pr) : [];
    const inc = sum(cur, 'pemasukan'), exp = sum(cur, 'pengeluaran'), saldo = inc - exp;
    const pExp = sum(prev, 'pengeluaran');
    const ch = pctChange(exp, pExp);
    let pill = pr ? 'Belum ada pembanding (' + prevLabel() + ')' : 'Sejak ' + fmtTgl(r.from);
    if (ch !== null) pill = (ch > 0 ? '▲ ' : ch < 0 ? '▼ ' : '＝ ') + Math.abs(ch).toFixed(ch === 0 ? 0 : 1).replace('.', ',') + '% vs ' + prevLabel();

    let h = periodeUI();
    h += '<section class="hero"><small>Total Pengeluaran</small><div class="big">' + rp(exp) + '</div><div class="per">' + esc(fmtRange(r)) + '</div><span class="pill">' + pill + '</span></section>';
    h += '<div class="minis"><div class="card mini"><small>Pemasukan</small><strong class="pos">' + rp(inc) + '</strong></div><div class="card mini"><small>Selisih</small><strong class="' + (saldo < 0 ? 'neg' : 'pos') + '">' + rp(saldo) + '</strong></div></div>';
    if (state.mode !== 'all') h += akumulasiCard();

    if (cur.length) h += '<div class="card"><h3>Insight periode ini</h3>' + insights(cur, r, exp, inc, pExp) + '</div>';
    else h += '<div class="card">' + kosong('🌤️', 'Belum ada transaksi', 'Tidak ada catatan pada periode ini.', true) + '</div>';

    const terbaru = semua().slice(0, 5);
    if (terbaru.length) {
      h += '<div class="sec-h"><h2>Transaksi terbaru</h2><button class="link" data-act="tab" data-v="riwayat">Lihat semua</button></div><div class="list">' + terbaru.map(txRow).join('') + '</div>';
    }
    return h;
  }

  function insights(cur, r, exp, inc, pExp) {
    const out = [];
    const perKat = {};
    cur.filter((t) => t.jenis === 'pengeluaran').forEach((t) => { perKat[t.kategori] = (perKat[t.kategori] || 0) + t.nominal; });
    const top = Object.keys(perKat).sort((a, b) => perKat[b] - perKat[a])[0];
    if (top) {
      const c = state.cats.find((x) => x.jenis === 'pengeluaran' && x.nama === top);
      out.push([c ? c.ikon : '📦', 'Pengeluaran terbesar: <b>' + esc(top) + '</b>', rp(perKat[top]) + ' · ' + Math.round((perKat[top] / exp) * 100) + '% dari total pengeluaran']);
    }
    const ch = pctChange(exp, pExp);
    if (ch !== null && exp + pExp > 0) {
      const diff = Math.abs(exp - pExp);
      out.push([ch > 0 ? '📈' : ch < 0 ? '📉' : '➖',
        ch === 0 ? 'Pengeluaran sama dengan ' + prevLabel() : 'Pengeluaran ' + (ch > 0 ? '<b>naik</b>' : '<b>turun</b>') + ' ' + Math.abs(ch).toFixed(1).replace('.', ',') + '%',
        rp(diff) + (ch > 0 ? ' lebih banyak' : ch < 0 ? ' lebih hemat' : '') + ' dibanding ' + prevLabel() + ' (' + rp(pExp) + ')']);
    }
    if (inc > 0) {
      const sisa = inc - exp;
      out.push([sisa >= 0 ? '💚' : '⚠️', sisa >= 0 ? 'Sisa <b>' + Math.round((sisa / inc) * 100) + '%</b> dari pemasukan' : 'Pengeluaran <b>melebihi</b> pemasukan', rp(Math.abs(sisa)) + (sisa >= 0 ? ' masih tersisa' : ' defisit') + ' pada periode ini']);
    }
    const hari = Math.max(1, Math.round((Math.min(parse(r.to), today()) - parse(r.from)) / 864e5) + 1);
    if (exp > 0) out.push(['🗓️', 'Rata-rata <b>' + rp(exp / hari) + '</b> per hari', 'dihitung dari ' + hari + ' hari pada periode ini']);
    const besar = cur.filter((t) => t.jenis === 'pengeluaran').sort((a, b) => b.nominal - a.nominal)[0];
    if (besar) out.push(['💸', 'Transaksi terbesar: <b>' + rp(besar.nominal) + '</b>', esc(besar.kategori) + ' · ' + fmtPendek(besar.tanggal) + (besar.catatan ? ' · ' + esc(besar.catatan) : '')]);
    out.push(['🧾', '<b>' + cur.length + '</b> transaksi', 'tercatat pada periode ini']);
    return out.map((o) => '<div class="ins"><div class="e">' + o[0] + '</div><div><p>' + o[1] + '</p><small>' + o[2] + '</small></div></div>').join('');
  }

  /* ---------- Tampilan: Riwayat ---------- */
  function viewRiwayat() {
    if (!state.loaded) return skeleton();
    const f = state.filter;
    const namaKat = Array.from(new Set(state.cats.map((c) => c.nama))).sort();
    return '<div class="filters">' +
      '<label class="full">Cari<input type="search" id="h-q" placeholder="Cari catatan atau kategori…" value="' + esc(f.q) + '" autocomplete="off"></label>' +
      '<label>Jenis<select id="h-j"><option value="">Semua</option><option value="pengeluaran"' + (f.jenis === 'pengeluaran' ? ' selected' : '') + '>Pengeluaran</option><option value="pemasukan"' + (f.jenis === 'pemasukan' ? ' selected' : '') + '>Pemasukan</option></select></label>' +
      '<label>Kategori<select id="h-k"><option value="">Semua</option>' + namaKat.map((n) => '<option' + (f.cat === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' +
      '<label>Dari tanggal<input type="date" id="h-f" value="' + f.from + '"></label>' +
      '<label>Sampai tanggal<input type="date" id="h-t" value="' + f.to + '"></label>' +
      '</div><div id="h-list">' + histList() + '</div>';
  }

  function histList() {
    const f = state.filter, q = f.q.trim().toLowerCase();
    const hasil = semua().filter((t) =>
      (!f.jenis || t.jenis === f.jenis) && (!f.cat || t.kategori === f.cat) && (!f.from || t.tanggal >= f.from) && (!f.to || t.tanggal <= f.to) &&
      (!q || (t.catatan + ' ' + t.kategori).toLowerCase().indexOf(q) >= 0));
    if (!hasil.length) {
      return state.tx.length || state.pending.length
        ? '<div class="card">' + kosong('🔍', 'Tidak ada hasil', 'Coba ubah kata kunci atau filter.', false) + '</div>'
        : '<div class="card">' + kosong('🧾', 'Belum ada transaksi', 'Catat pengeluaran atau pemasukan pertamamu.', true) + '</div>';
    }
    let h = '<div class="sumline"><span>' + hasil.length + ' transaksi</span><span><span class="pos">+' + rp(sum(hasil, 'pemasukan')) + '</span> · <span class="neg">−' + rp(sum(hasil, 'pengeluaran')) + '</span></span></div><div class="list">';
    let tgl = '';
    hasil.slice(0, state.histLimit).forEach((t) => {
      if (t.tanggal !== tgl) {
        tgl = t.tanggal;
        const hari = hasil.filter((x) => x.tanggal === tgl);
        h += '<div class="day-h"><span>' + fmtPendek(tgl) + ' ' + parse(tgl).getFullYear() + '</span><span>' + (sum(hari, 'pengeluaran') ? '−' + rp(sum(hari, 'pengeluaran')) : '') + '</span></div>';
      }
      h += txRow(t);
    });
    h += '</div>';
    if (hasil.length > state.histLimit) h += '<button class="btn block" data-act="more">Tampilkan lebih banyak</button>';
    return h;
  }

  /* ---------- Tampilan: Grafik ---------- */
  function donut(items, total) {
    let off = 25;
    const seg = items.map((it, i) => {
      const p = (it.v / total) * 100, d = Math.max(p - 0.6, 0.01);
      const s = '<circle class="seg-c" cx="21" cy="21" r="15.9155" fill="none" stroke="' + WARNA[i % WARNA.length] + '" stroke-width="5" stroke-dasharray="' + d + ' ' + (100 - d) + '" stroke-dashoffset="' + off + '"></circle>';
      off -= p; return s;
    }).join('');
    return '<svg viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="15.9155" fill="none" stroke="#eef2f7" stroke-width="5"></circle>' + seg + '</svg>';
  }

  function buckets() {
    const t = today(), out = [];
    const peta = {};
    if (state.trendMode === 'harian') {
      for (let i = 29; i >= 0; i--) { const d = addDays(t, -i); const k = ymd(d); const b = { k: k, label: String(d.getDate()), full: fmtTgl(k), inc: 0, exp: 0 }; out.push(b); peta[k] = b; }
      semua().forEach((x) => { const b = peta[x.tanggal]; if (b) b[x.jenis === 'pemasukan' ? 'inc' : 'exp'] += x.nominal; });
    } else {
      for (let i = 11; i >= 0; i--) { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); const k = d.getFullYear() + '-' + pad(d.getMonth() + 1); const b = { k: k, label: BULAN[d.getMonth()], full: BULAN[d.getMonth()] + ' ' + d.getFullYear(), inc: 0, exp: 0 }; out.push(b); peta[k] = b; }
      semua().forEach((x) => { const b = peta[x.tanggal.slice(0, 7)]; if (b) b[x.jenis === 'pemasukan' ? 'inc' : 'exp'] += x.nominal; });
    }
    return out;
  }

  function trendSvg(bs) {
    const W = 340, H = 170, pb = 22, pt = 8, n = bs.length, slot = W / n;
    const max = Math.max(1, ...bs.map((b) => Math.max(b.inc, b.exp)));
    const bw = Math.min(11, slot * 0.36), ch = H - pb - pt;
    let g = '<defs><linearGradient id="gE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f472b6"/><stop offset="1" stop-color="#e11d74"/></linearGradient><linearGradient id="gI" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#0d9488"/></linearGradient></defs>';
    g += '<line x1="0" x2="' + W + '" y1="' + (H - pb) + '" y2="' + (H - pb) + '" stroke="#e8eef6"/>';
    bs.forEach((b, i) => {
      const cx = slot * i + slot / 2;
      const he = (b.exp / max) * ch, hi = (b.inc / max) * ch;
      g += '<g><title>' + esc(b.full) + ' — Keluar ' + rp(b.exp) + ', Masuk ' + rp(b.inc) + '</title>';
      if (b.exp > 0) g += '<rect x="' + (cx - bw - 0.5) + '" y="' + (H - pb - he) + '" width="' + bw + '" height="' + Math.max(he, 2) + '" rx="3" fill="url(#gE)"/>';
      if (b.inc > 0) g += '<rect x="' + (cx + 0.5) + '" y="' + (H - pb - hi) + '" width="' + bw + '" height="' + Math.max(hi, 2) + '" rx="3" fill="url(#gI)"/>';
      g += '</g>';
      if (state.trendMode === 'bulanan' || i % 5 === 4 || i === 0) g += '<text x="' + cx + '" y="' + (H - 6) + '" font-size="9.5" text-anchor="middle" fill="#94a3b8">' + esc(b.label) + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Grafik tren pemasukan dan pengeluaran">' + g + '</svg>';
  }

  function viewGrafik() {
    if (!state.loaded) return skeleton();
    const r = getRange(), cur = inRange(r), j = state.chartJenis;
    const total = sum(cur, j), per = {};
    cur.filter((t) => t.jenis === j).forEach((t) => { per[t.kategori] = (per[t.kategori] || 0) + t.nominal; });
    const items = Object.keys(per).map((k) => ({ k: k, v: per[k] })).sort((a, b) => b.v - a.v);

    let h = periodeUI();
    h += '<div class="card"><h3>Per kategori · ' + esc(fmtRange(r)) + '</h3>' +
      '<div class="seg"><button data-act="cj" data-v="pengeluaran" class="' + (j === 'pengeluaran' ? 'on pengeluaran' : '') + '">Pengeluaran</button><button data-act="cj" data-v="pemasukan" class="' + (j === 'pemasukan' ? 'on pemasukan' : '') + '">Pemasukan</button></div>';
    if (!items.length) h += kosong('📊', 'Belum ada data', 'Tidak ada ' + JENIS[j].toLowerCase() + ' pada periode ini.', false);
    else {
      h += '<div class="donut-w">' + donut(items.map((i) => ({ v: i.v })), total) + '<div class="donut-c"><small>Total</small><b>' + rp(total) + '</b></div></div>';
      h += items.map((it, i) => {
        const c = state.cats.find((x) => x.jenis === j && x.nama === it.k), p = (it.v / total) * 100;
        return '<div class="leg"><span class="dot" style="background:' + WARNA[i % WARNA.length] + '"></span><div class="n"><div>' + esc(c ? c.ikon : '📦') + ' ' + esc(it.k) + '</div><div class="bar"><i style="width:' + p.toFixed(1) + '%;background:' + WARNA[i % WARNA.length] + '"></i></div></div><div class="v">' + rp(it.v) + '<small>' + p.toFixed(1).replace('.', ',') + '%</small></div></div>';
      }).join('');
    }
    h += '</div>';

    const bs = buckets();
    const rata = bs.reduce((a, b) => a + b.exp, 0) / bs.length;
    const maks = bs.slice().sort((a, b) => b.exp - a.exp)[0];
    h += '<div class="card chart"><h3>Tren ' + (state.trendMode === 'harian' ? '30 hari terakhir' : '12 bulan terakhir') + '</h3>' +
      '<div class="seg"><button data-act="tm" data-v="harian" class="' + (state.trendMode === 'harian' ? 'on' : '') + '">Harian</button><button data-act="tm" data-v="bulanan" class="' + (state.trendMode === 'bulanan' ? 'on' : '') + '">Bulanan</button></div>' +
      trendSvg(bs) +
      '<div class="legend-row"><span style="--c:#e11d74">Pengeluaran</span><span style="--c:#0d9488">Pemasukan</span></div>' +
      (maks && maks.exp > 0 ? '<p class="sub" style="margin-top:10px">Rata-rata pengeluaran <b>' + rp(rata) + '</b> per ' + (state.trendMode === 'harian' ? 'hari' : 'bulan') + ' · tertinggi pada <b>' + esc(maks.full) + '</b> (' + rp(maks.exp) + ')</p>' : '') + '</div>';
    h += rekapCard();
    return h;
  }

  /* ---------- Tampilan: Akun ---------- */
  function viewAkun() {
    return '<div class="menu">' +
      (CFG.SHEET_URL ? '<a class="btn" style="text-decoration:none;display:flex;align-items:center;gap:10px" href="' + esc(CFG.SHEET_URL) + '" target="_blank" rel="noopener">📄 Buka Google Sheets</a>' : '') +
      '<button class="btn" data-act="refresh">🔄 Segarkan data</button>' +
      (state.installEvt ? '<button class="btn" data-act="install">📲 Pasang ke layar utama</button>' : '') +
      '<button class="btn danger" data-act="logout">🔒 Keluar (hapus PIN dari HP ini)</button></div>' +
      '<p class="sub" style="text-align:center;margin-top:18px">Keuangan Tegar · data tersimpan di Google Sheets<br>' + (state.pending.length ? '⏳ ' + state.pending.length + ' transaksi menunggu dikirim' : 'Semua data tersinkron') + '</p>';
  }

  /* ---------- Render ---------- */
  function render() {
    if (!state.pin) return;
    $('#hello').textContent = 'Catatan pemasukan & pengeluaran';
    document.querySelectorAll('.nav [data-act="tab"]').forEach((b) => b.classList.toggle('on', b.dataset.v === state.tab));
    const v = $('#view');
    const fn = { beranda: viewBeranda, riwayat: viewRiwayat, grafik: viewGrafik, akun: viewAkun }[state.tab];
    v.innerHTML = '<div class="view-in">' + fn() + '</div>';
  }

  /* ---------- Login ---------- */
  function showLogin(pesan) {
    $('#main').hidden = true;
    const el = $('#login'); el.hidden = false;
    if (!CFG.API_URL) {
      el.innerHTML = '<div class="logo">⚙️</div><h1>Belum dikonfigurasi</h1><p class="sub">Isi <b>API_URL</b> di berkas <b>js/config.js</b> dengan alamat Web App Apps Script, lalu muat ulang.</p>';
      return;
    }
    el.innerHTML = '<form id="lf" novalidate><div class="logo">💸</div><h1>Keuangan Tegar</h1><p class="sub">Masukkan PIN untuk membuka catatan</p>' +
      '<label>PIN<input type="password" id="lf-pin" autocomplete="current-password" inputmode="text" placeholder="PIN rahasia"></label><em class="err" id="lf-err">' + esc(pesan || '') + '</em>' +
      '<div class="actions"><button class="btn primary" id="lf-go" type="submit">Masuk</button></div></form>';
    setTimeout(() => { const p = $('#lf-pin'); if (p) p.focus(); }, 50);
  }

  async function submitLogin(e) {
    e.preventDefault();
    const pin = $('#lf-pin').value.trim();
    if (!pin) { $('#lf-err').textContent = 'PIN wajib diisi.'; return; }
    const btn = $('#lf-go'); btn.disabled = true; btn.textContent = 'Memeriksa…';
    state.pin = pin;
    try {
      const d = await api('list');
      state.tx = d.transaksi; state.cats = d.kategori; state.loaded = true;
      store.set('kk_pin', pin); saveCache();
      startMain();
    } catch (err) {
      state.pin = '';
      btn.disabled = false; btn.textContent = 'Masuk';
      $('#lf-err').textContent = isNet(err) ? 'Tidak ada koneksi internet.' : err.message;
    }
  }

  function startMain() {
    $('#login').hidden = true; $('#login').innerHTML = ''; $('#main').hidden = false;
    state.tab = 'beranda'; render(); load();
  }

  /* ---------- Sheet tambah/edit ---------- */
  let S = null; // state sheet

  function openSheet(t) {
    if (t && t.pending) { toast('Transaksi ini masih menunggu dikirim ke spreadsheet.', 'warn'); return; }
    S = {
      edit: !!t, id: t ? t.id : newId(), jenis: t ? t.jenis : 'pengeluaran', kategori: t ? t.kategori : '',
      tanggal: t ? t.tanggal : ymd(today()),
      nominal: t ? String(t.nominal) : '', catatan: t ? t.catatan : '', saving: false
    };
    const el = $('#sheet'); el.hidden = false;
    el.innerHTML = '<div class="scrim" data-act="close-sheet"></div><form class="panel" id="f" novalidate aria-label="Form transaksi"><div class="grab"></div>' +
      '<h2>' + (S.edit ? 'Edit transaksi' : 'Tambah transaksi') + '</h2>' +
      (S.edit ? '' : '<div class="seg" id="s-jenis"></div>') +
      '<label>Nominal<div class="rp"><b>Rp</b><input id="f-nom" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (S.nominal ? ribuan(Number(S.nominal)) : '') + '"></div></label><em class="err" id="e-nom"></em>' +
      '<div class="lbl">Kategori</div><div class="cats" id="s-cats"></div><em class="err" id="e-kat"></em>' +
      '<div class="row2"><label>Tanggal<input type="date" id="f-tgl" value="' + S.tanggal + '"></label></div><em class="err" id="e-tgl"></em>' +
      '<label style="margin-top:12px">Catatan (opsional)<input type="text" id="f-cat" maxlength="200" placeholder="mis. makan siang" value="' + esc(S.catatan) + '"></label>' +
      '<div class="actions">' + (S.edit ? '<button type="button" class="btn danger" data-act="del">Hapus</button>' : '') + '<button type="submit" class="btn primary" id="f-save">Simpan</button></div></form>';
    sheetPartial();
    if (!S.edit) setTimeout(() => { const n = $('#f-nom'); if (n) n.focus(); }, 120);
  }

  function sheetPartial() {
    const sj = $('#s-jenis');
    if (sj) sj.innerHTML = ['pengeluaran', 'pemasukan'].map((j) => '<button type="button" data-act="sj" data-v="' + j + '" class="' + (S.jenis === j ? 'on ' + j : '') + '">' + JENIS[j] + '</button>').join('');
    const list = catsOf(S.jenis);
    if (S.kategori && !list.some((c) => c.nama === S.kategori)) list.push({ nama: S.kategori, ikon: ikon({ jenis: S.jenis, kategori: S.kategori }) });
    $('#s-cats').innerHTML = list.map((c) => '<button type="button" class="cat' + (S.kategori === c.nama ? ' on' : '') + '" data-act="sk" data-v="' + esc(c.nama) + '"><span>' + esc(c.ikon) + '</span>' + esc(c.nama) + '</button>').join('');
  }

  function closeSheet() { const el = $('#sheet'); el.hidden = true; el.innerHTML = ''; S = null; }

  function galat(id, msg) {
    const e = $('#' + id); if (e) e.textContent = msg || '';
    return !msg;
  }

  async function submitSheet(ev) {
    ev.preventDefault();
    if (!S || S.saving) return;
    const nom = Number(($('#f-nom').value || '').replace(/\D/g, ''));
    const tgl = $('#f-tgl').value;
    let ok = true;
    ok = galat('e-nom', !nom || nom <= 0 ? 'Nominal wajib diisi dan harus lebih dari 0.' : '') && ok;
    ok = galat('e-kat', !S.kategori ? 'Pilih salah satu kategori.' : '') && ok;
    ok = galat('e-tgl', !/^\d{4}-\d{2}-\d{2}$/.test(tgl) ? 'Tanggal wajib diisi.' : '') && ok;
    if (!ok) {
      const p = $('#f'); p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake');
      toast('Periksa kembali isian yang ditandai.', 'err');
      return;
    }
    const obj = { id: S.id, jenis: S.jenis, tanggal: tgl, nominal: nom, kategori: S.kategori, catatan: ($('#f-cat').value || '').trim(), dibuat: Date.now() };
    const sedangEdit = S.edit;
    S.saving = true;
    const btn = $('#f-save'); btn.disabled = true; btn.textContent = 'Menyimpan…';
    let hasil;
    try {
      hasil = await api(sedangEdit ? 'update' : 'add', { transaksi: obj });
    } catch (e) {
      if (onAuthError(e)) { closeSheet(); return; }
      if (isNet(e) && !sedangEdit) {
        state.pending.push(obj); savePending(); closeSheet(); render();
        toast('Tidak ada sinyal. Disimpan di HP dan dikirim otomatis nanti.', 'warn');
        return;
      }
      toast('Gagal menyimpan: ' + e.message, 'err');
      if (S) { S.saving = false; }
      btn.disabled = false; btn.textContent = 'Simpan';
      return;
    }
    upsert(hasil.transaksi); saveCache();
    closeSheet(); render();
    toast(sedangEdit ? 'Perubahan tersimpan ke spreadsheet ✓' : 'Tersimpan ke spreadsheet ✓', 'ok');
  }

  async function hapusSheet() {
    const t = state.tx.find((x) => x.id === S.id && x.jenis === S.jenis);
    if (!t) return;
    const yakin = await konfirmasi('Hapus transaksi ini?',
      '<b>' + rp(t.nominal) + '</b> · ' + esc(t.kategori) + '<br>' + fmtTgl(t.tanggal) + '<br><br>Barisnya juga akan terhapus dari Google Sheets dan tidak bisa dikembalikan dari aplikasi.', 'Ya, hapus');
    if (!yakin) return;
    const btn = $('[data-act="del"]'); if (btn) { btn.disabled = true; btn.textContent = 'Menghapus…'; }
    try {
      await api('delete', { jenis: t.jenis, id: t.id });
      state.tx = state.tx.filter((x) => !(x.id === t.id && x.jenis === t.jenis)); saveCache();
      closeSheet(); render(); toast('Transaksi dihapus ✓', 'ok');
    } catch (e) {
      if (onAuthError(e)) { closeSheet(); return; }
      toast('Gagal menghapus: ' + e.message, 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Hapus'; }
    }
  }

  /* ---------- Event ---------- */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v;
    switch (act) {
      case 'tab': state.tab = v; render(); window.scrollTo({ top: 0 }); break;
      case 'mode': state.mode = v; render(); break;
      case 'add': openSheet(null); break;
      case 'edit': { const t = semua().find((x) => x.id === b.dataset.id && x.jenis === b.dataset.j); if (t) openSheet(t); break; }
      case 'close-sheet': closeSheet(); break;
      case 'del': hapusSheet(); break;
      case 'refresh': load(); toast('Menyegarkan data…', 'ok'); break;
      case 'logout':
        konfirmasi('Keluar dari aplikasi?', 'PIN akan dihapus dari HP ini. Data di spreadsheet tidak terpengaruh.', 'Keluar').then((y) => {
          if (!y) return;
          state.pin = ''; store.del('kk_pin'); store.del('kk_cache'); state.tx = []; state.loaded = false; showLogin('');
        });
        break;
      case 'install': if (state.installEvt) { state.installEvt.prompt(); state.installEvt = null; render(); } break;
      case 'cj': state.chartJenis = v; render(); break;
      case 'tm': state.trendMode = v; render(); break;
      case 'more': state.histLimit += 60; $('#h-list').innerHTML = histList(); break;
      case 'morerk': state.rekapLimit += 12; render(); break;
      case 'sj': S.jenis = v; S.kategori = ''; sheetPartial(); break;
      case 'sk': S.kategori = v; galat('e-kat', ''); sheetPartial(); break;
      default: break;
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'f') submitSheet(e);
    if (e.target.id === 'lf') submitLogin(e);
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'f-nom') {
      const d = t.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
      t.value = d ? ribuan(Number(d)) : '';
      galat('e-nom', '');
    } else if (t.id === 'h-q') { state.filter.q = t.value; state.histLimit = 60; $('#h-list').innerHTML = histList(); }
  });

  document.addEventListener('change', (e) => {
    const t = e.target, f = state.filter;
    const map = { 'h-j': 'jenis', 'h-k': 'cat', 'h-f': 'from', 'h-t': 'to' };
    if (map[t.id]) { f[map[t.id]] = t.value; state.histLimit = 60; $('#h-list').innerHTML = histList(); return; }
    if (t.id === 'c-from' || t.id === 'c-to') {
      const a = $('#c-from').value || state.custom.from, b = $('#c-to').value || state.custom.to;
      state.custom = a <= b ? { from: a, to: b } : { from: b, to: a };
      render();
    }
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S && !$('#confirm').classList.contains('on')) closeSheet(); });
  window.addEventListener('online', () => { if (state.pin) load(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.pin && state.loaded && !state.loading) load(); });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installEvt = e; if (state.tab === 'akun') render(); });

  /* ---------- Mulai ---------- */
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  if (!CFG.API_URL || !state.pin) showLogin('');
  else startMain();
})();
