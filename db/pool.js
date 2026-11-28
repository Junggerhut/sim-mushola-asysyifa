const mysql = require('mysql2/promise');

const DB_CONFIG = {
  host: process.env.DB_HOST || process.env.MYSQLHOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
  user: process.env.DB_USER || process.env.MYSQLUSER || 'root',
  password: process.env.DB_PASSWORD ?? process.env.MYSQLPASSWORD ?? '',
  database: process.env.DB_NAME || process.env.MYSQLDATABASE || 'sim_mushola_asysyifa',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true
};

const pool = mysql.createPool(DB_CONFIG);

const BULAN_NAMA = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const BULAN_SINGKAT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
];

function formatRupiah(angka) {
  const n = Math.round(Number(angka || 0));
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${abs}`;
}

function formatTanggalID(dateStr) {
  if (!dateStr) return '-';
  const parts = String(dateStr).slice(0, 10).split('-');
  if (parts.length !== 3) return String(dateStr);
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

function formatBulanTahun(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '';
  const [y, m] = ym.split('-');
  return `${BULAN_NAMA[Number(m) - 1]} ${y}`;
}

function formatBulanSingkat(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '';
  const [y, m] = ym.split('-');
  return `${BULAN_SINGKAT[Number(m) - 1]} ${y.slice(2)}`;
}

async function generateKodeTransaksi(conn, jenis, tanggal) {
  const prefix = jenis === 'masuk' ? 'KM' : 'KK';
  const parts = String(tanggal).slice(0, 10).split('-');
  const yymm = parts[0].slice(2) + parts[1];
  const likePattern = `${prefix}-${yymm}-%`;
  const [rows] = await conn.query(
    'SELECT kode_transaksi FROM transaksi_kas WHERE kode_transaksi LIKE ? ORDER BY kode_transaksi DESC LIMIT 1 FOR UPDATE',
    [likePattern]
  );
  let nextNum = 1;
  if (rows.length > 0) {
    const lastPart = rows[0].kode_transaksi.split('-').pop();
    nextNum = Number(lastPart) + 1;
  }
  return `${prefix}-${yymm}-${String(nextNum).padStart(3, '0')}`;
}

async function generateKodeBarang(conn) {
  const [rows] = await conn.query(
    "SELECT kode_barang FROM inventaris WHERE kode_barang LIKE 'INV-%' ORDER BY kode_barang DESC LIMIT 1 FOR UPDATE"
  );
  let nextNum = 1;
  if (rows.length > 0) {
    const lastPart = rows[0].kode_barang.split('-').pop();
    nextNum = Number(lastPart) + 1;
  }
  return `INV-${String(nextNum).padStart(3, '0')}`;
}

async function getSaldoSaatIni(conn = pool) {
  const [rows] = await conn.query(
    `SELECT
      COALESCE(SUM(CASE WHEN k.jenis = 'masuk' THEN t.jumlah ELSE 0 END), 0) AS total_masuk,
      COALESCE(SUM(CASE WHEN k.jenis = 'keluar' THEN t.jumlah ELSE 0 END), 0) AS total_keluar
     FROM transaksi_kas t
     JOIN kategori_transaksi k ON k.id = t.kategori_id`
  );
  const totalMasuk = Number(rows[0].total_masuk || 0);
  const totalKeluar = Number(rows[0].total_keluar || 0);
  return {
    totalMasuk,
    totalKeluar,
    saldo: totalMasuk - totalKeluar
  };
}

async function logAudit(conn, { tabel, recordId, aksi, ringkasan, userId }) {
  await conn.query(
    'INSERT INTO audit_log (tabel, record_id, aksi, ringkasan, user_id) VALUES (?, ?, ?, ?, ?)',
    [tabel, recordId, aksi, String(ringkasan).slice(0, 255), userId]
  );
}

module.exports = {
  DB_CONFIG,
  pool,
  formatRupiah,
  formatTanggalID,
  formatBulanTahun,
  formatBulanSingkat,
  generateKodeTransaksi,
  generateKodeBarang,
  getSaldoSaatIni,
  logAudit
};
