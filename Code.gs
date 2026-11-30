/**
 * CATATAN KEUANGAN TEGAR — Backend (Google Apps Script)
 * Hanya mencatat pemasukan & pengeluaran.
 * Script ini ditempel di spreadsheet (Ekstensi > Apps Script), lalu di-deploy sebagai Web App.
 *
 * Langkah singkat:
 *  1. Jalankan fungsi  setup      (sekali) -> menyiapkan sheet "Pengeluaran", "Pemasukan", "Kategori"
 *  2. Ubah PIN di fungsi aturPin lalu jalankan (sekali) -> menyimpan PIN rahasia
 *  3. Deploy > Deployment baru > Aplikasi web (Jalankan sebagai: Saya, Akses: Siapa saja)
 */

const SHEET = { pengeluaran: 'Pengeluaran', pemasukan: 'Pemasukan' };
const NAMA_KATEGORI = 'Kategori';
const ZONA = 'Asia/Jakarta';
const HEADER = ['ID', 'Tanggal', 'Nominal', 'Kategori', 'Catatan', 'Dibuat Pada'];

const KATEGORI_AWAL = [
  ['Pengeluaran', 'Makan & Minum', '🍜'],
  ['Pengeluaran', 'Belanja Harian', '🛒'],
  ['Pengeluaran', 'Transportasi', '🚗'],
  ['Pengeluaran', 'Tagihan & Utilitas', '💡'],
  ['Pengeluaran', 'Tempat Tinggal', '🏠'],
  ['Pengeluaran', 'Kesehatan', '💊'],
  ['Pengeluaran', 'Hiburan', '🎬'],
  ['Pengeluaran', 'Belanja', '🛍️'],
  ['Pengeluaran', 'Pendidikan', '📚'],
  ['Pengeluaran', 'Kencan', '💕'],
  ['Pengeluaran', 'Lainnya', '📦'],
  ['Pemasukan', 'Gaji', '💼'],
  ['Pemasukan', 'Bonus', '🎁'],
  ['Pemasukan', 'Freelance', '💻'],
  ['Pemasukan', 'Hadiah', '🎀'],
  ['Pemasukan', 'Lainnya', '💰']
];

/* ============ SETUP (jalankan manual dari editor) ============ */

function siapkanSheet_(ss, nama, warna) {
  let sh = ss.getSheetByName(nama);
  if (!sh) sh = ss.insertSheet(nama);
  sh.getRange(1, 1, 1, Math.max(sh.getMaxColumns(), 7)).clearContent().clearFormat(); // bersihkan sisa header lama
  sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER])
    .setFontWeight('bold').setBackground(warna).setHorizontalAlignment('center');
  sh.setFrozenRows(1);
  sh.getRange('B2:B').setNumberFormat('dd/mm/yyyy');
  sh.getRange('C2:C').setNumberFormat('"Rp" #,##0');
  sh.getRange('D2:E').setNumberFormat('@'); // teks biasa: catatan "=..." tidak dianggap rumus
  sh.getRange('F2:F').setNumberFormat('dd/mm/yyyy hh:mm');
  [90, 100, 120, 160, 260, 140].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  return sh;
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(ZONA);
  ss.setSpreadsheetLocale('id_ID');

  // Sheet pertama bawaan (hasil pembuatan) dijadikan "Pengeluaran"
  if (!ss.getSheetByName(SHEET.pengeluaran)) ss.getSheets()[0].setName(SHEET.pengeluaran);
  siapkanSheet_(ss, SHEET.pengeluaran, '#fee2e2');
  siapkanSheet_(ss, SHEET.pemasukan, '#d1fae5');

  let kat = ss.getSheetByName(NAMA_KATEGORI);
  if (!kat) {
    kat = ss.insertSheet(NAMA_KATEGORI);
    kat.getRange(1, 1, 1, 3).setValues([['Jenis (Pengeluaran/Pemasukan)', 'Nama Kategori', 'Ikon (emoji)']])
      .setFontWeight('bold').setBackground('#e0f2fe');
    kat.getRange(2, 1, KATEGORI_AWAL.length, 3).setValues(KATEGORI_AWAL);
    kat.setColumnWidth(1, 190);
    kat.setColumnWidth(2, 200);
    kat.setColumnWidth(3, 110);
    kat.setFrozenRows(1);
  }
  SpreadsheetApp.flush();
  Logger.log('Setup selesai. Sekarang jalankan aturPin.');
}

/** Ganti nilai PIN di bawah (min. 6 karakter), simpan, lalu jalankan fungsi ini sekali. */
function aturPin() {
  const PIN_BARU = 'GANTI_PIN_ANDA';
  if (PIN_BARU === 'GANTI_PIN_ANDA' || String(PIN_BARU).length < 6) {
    throw new Error('Ganti PIN_BARU dengan PIN pilihanmu (minimal 6 karakter) lalu jalankan lagi.');
  }
  PropertiesService.getScriptProperties().setProperty('PIN', String(PIN_BARU));
  Logger.log('PIN tersimpan. Sebaiknya kembalikan PIN di kode ini menjadi GANTI_PIN_ANDA.');
}

/* ============ ENDPOINT WEB APP ============ */

function doGet() {
  return json_({ ok: true, pesan: 'API Catatan Keuangan Tegar aktif.' });
}

function doPost(e) {
  let req = {};
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Format permintaan tidak valid.' });
  }
  try {
    cekPin_(req.pin);
    switch (req.action) {
      case 'list':
        return json_({ ok: true, transaksi: bacaSemua_(), kategori: bacaKategori_() });
      case 'add':
        return json_({ ok: true, transaksi: tambah_(req.transaksi) });
      case 'update':
        return json_({ ok: true, transaksi: ubah_(req.transaksi) });
      case 'delete':
        return json_({ ok: true, id: hapus_(req.jenis, req.id) });
      default:
        throw new Error('Aksi tidak dikenal.');
    }
  } catch (err) {
    return json_({ ok: false, error: err.message || String(err), code: err.code || '' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ============ KEAMANAN ============ */

function cekPin_(pin) {
  const cache = CacheService.getScriptCache();
  const gagal = Number(cache.get('gagal') || 0);
  if (gagal >= 10) {
    const e = new Error('Terlalu banyak percobaan salah. Coba lagi 15 menit lagi.');
    e.code = 'LOCK';
    throw e;
  }
  const asli = PropertiesService.getScriptProperties().getProperty('PIN');
  if (!asli) throw new Error('PIN belum diatur. Jalankan fungsi aturPin di Apps Script.');
  if (String(pin || '') !== asli) {
    cache.put('gagal', String(gagal + 1), 900);
    const e = new Error('PIN salah.');
    e.code = 'PIN';
    throw e;
  }
  if (gagal > 0) cache.remove('gagal');
}

function kunci_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ============ AKSES SHEET ============ */

function cekJenis_(jenis) {
  if (jenis !== 'pengeluaran' && jenis !== 'pemasukan') throw new Error('Jenis transaksi tidak valid.');
  return jenis;
}

function sheet_(jenis) {
  const nama = SHEET[cekJenis_(jenis)];
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nama);
  if (!sh) throw new Error('Sheet "' + nama + '" tidak ditemukan. Jalankan fungsi setup.');
  return sh;
}

function buatId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function tglKeString_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ZONA, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/yyyy ketikan manual
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}

function stringKeTgl_(s) {
  return Utilities.parseDate(s + ' 12:00', ZONA, 'yyyy-MM-dd HH:mm');
}

function petakan_(jenis, r) {
  return {
    id: String(r[0]),
    jenis: jenis,
    tanggal: tglKeString_(r[1]),
    nominal: Number(r[2]) || 0,
    kategori: String(r[3] || ''),
    catatan: String(r[4] || ''),
    dibuat: r[5] instanceof Date ? r[5].getTime() : 0
  };
}

function bacaJenis_(jenis) {
  const sh = sheet_(jenis);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const rows = sh.getRange(2, 1, last - 1, 6).getValues();
  const out = [];
  rows.forEach(function (r, i) {
    const adaIsi = r[2] !== '' && r[2] !== null;
    if (!r[0] && adaIsi) {
      // baris yang diketik manual di sheet: beri ID otomatis
      r[0] = buatId_();
      sh.getRange(i + 2, 1).setValue(r[0]);
    }
    if (!r[0]) return;
    const o = petakan_(jenis, r);
    if (o.tanggal) out.push(o);
  });
  return out;
}

function bacaSemua_() {
  return bacaJenis_('pengeluaran').concat(bacaJenis_('pemasukan'));
}

function bacaKategori_() {
  const kat = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NAMA_KATEGORI);
  const sumber = (!kat || kat.getLastRow() < 2)
    ? KATEGORI_AWAL
    : kat.getRange(2, 1, kat.getLastRow() - 1, 3).getValues();
  return sumber
    .filter(function (r) { return String(r[1]).trim() !== ''; })
    .map(function (r) {
      return {
        jenis: String(r[0]).trim().toLowerCase() === 'pemasukan' ? 'pemasukan' : 'pengeluaran',
        nama: String(r[1]).trim(),
        ikon: String(r[2] || '📦').trim()
      };
    });
}

function cariBaris_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function bersihkan_(x) {
  if (!x) throw new Error('Data kosong.');
  cekJenis_(x.jenis);
  const nominal = Math.round(Number(x.nominal));
  if (!isFinite(nominal) || nominal <= 0) throw new Error('Nominal harus lebih dari 0.');
  if (nominal > 999999999999) throw new Error('Nominal terlalu besar.');
  const tanggal = String(x.tanggal || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) throw new Error('Tanggal tidak valid.');
  const kategori = String(x.kategori || '').trim().slice(0, 60);
  if (!kategori) throw new Error('Kategori wajib dipilih.');
  const catatan = String(x.catatan || '').trim().slice(0, 200);
  return { jenis: x.jenis, tanggal: tanggal, nominal: nominal, kategori: kategori, catatan: catatan };
}

function cekId_(id) {
  const s = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(s)) throw new Error('ID transaksi tidak valid.');
  return s;
}

/* ============ CRUD ============ */

function tambah_(x) {
  const d = bersihkan_(x);
  const id = x.id ? cekId_(x.id) : buatId_();
  return kunci_(function () {
    const sh = sheet_(d.jenis);
    const ada = cariBaris_(sh, id);
    if (ada > 0) return petakan_(d.jenis, sh.getRange(ada, 1, 1, 6).getValues()[0]); // anti-dobel jika dikirim ulang
    sh.appendRow([id, stringKeTgl_(d.tanggal), d.nominal, d.kategori, d.catatan, new Date()]);
    return petakan_(d.jenis, sh.getRange(sh.getLastRow(), 1, 1, 6).getValues()[0]);
  });
}

function ubah_(x) {
  const d = bersihkan_(x);
  const id = cekId_(x.id);
  return kunci_(function () {
    const sh = sheet_(d.jenis);
    const baris = cariBaris_(sh, id);
    if (baris < 0) throw new Error('Transaksi tidak ditemukan (mungkin sudah dihapus).');
    sh.getRange(baris, 2, 1, 4).setValues([[stringKeTgl_(d.tanggal), d.nominal, d.kategori, d.catatan]]);
    return petakan_(d.jenis, sh.getRange(baris, 1, 1, 6).getValues()[0]);
  });
}

function hapus_(jenis, id) {
  id = cekId_(id);
  return kunci_(function () {
    const sh = sheet_(jenis);
    const baris = cariBaris_(sh, id);
    if (baris > 0) sh.deleteRow(baris);
    return id;
  });
}
