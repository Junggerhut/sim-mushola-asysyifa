const { pool, formatBulanSingkat } = require('./pool');

async function getMonthlyCashSeries(months = 6, endYm = null) {
  const params = [];
  let whereClause = '';
  if (endYm && /^\d{4}-\d{2}$/.test(endYm)) {
    whereClause = "WHERE DATE_FORMAT(t.tanggal, '%Y-%m') <= ?";
    params.push(endYm);
  }
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(t.tanggal, '%Y-%m') AS ym,
            COALESCE(SUM(CASE WHEN k.jenis = 'masuk' THEN t.jumlah ELSE 0 END), 0) AS masuk,
            COALESCE(SUM(CASE WHEN k.jenis = 'keluar' THEN t.jumlah ELSE 0 END), 0) AS keluar
     FROM transaksi_kas t
     JOIN kategori_transaksi k ON k.id = t.kategori_id
     ${whereClause}
     GROUP BY ym
     ORDER BY ym DESC
     LIMIT ?`,
    [...params, months]
  );

  return rows.reverse().map((r) => ({
    ym: r.ym,
    label: formatBulanSingkat(r.ym),
    masuk: Number(r.masuk || 0),
    keluar: Number(r.keluar || 0)
  }));
}

async function getMonthlyLedger(ym) {
  const startDate = `${ym}-01`;
  const [saldoRows] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN k.jenis = 'masuk' THEN t.jumlah ELSE -t.jumlah END), 0) AS saldo_awal
     FROM transaksi_kas t
     JOIN kategori_transaksi k ON k.id = t.kategori_id
     WHERE t.tanggal < ?`,
    [startDate]
  );
  const saldoAwal = Number(saldoRows[0].saldo_awal || 0);

  const [txRows] = await pool.query(
    `SELECT t.id, t.kode_transaksi, t.tanggal, t.jumlah, t.keterangan, t.bukti_nota,
            k.nama AS kategori_nama, k.jenis
     FROM transaksi_kas t
     JOIN kategori_transaksi k ON k.id = t.kategori_id
     WHERE DATE_FORMAT(t.tanggal, '%Y-%m') = ?
     ORDER BY t.tanggal ASC, t.id ASC`,
    [ym]
  );

  let running = saldoAwal;
  let totalMasuk = 0;
  let totalKeluar = 0;
  const rows = txRows.map((row) => {
    const jumlah = Number(row.jumlah || 0);
    if (row.jenis === 'masuk') {
      running += jumlah;
      totalMasuk += jumlah;
    } else {
      running -= jumlah;
      totalKeluar += jumlah;
    }
    return { ...row, jumlah, saldo_berjalan: running };
  });

  const [katRows] = await pool.query(
    `SELECT k.nama, k.jenis, COALESCE(SUM(t.jumlah), 0) AS total
     FROM transaksi_kas t
     JOIN kategori_transaksi k ON k.id = t.kategori_id
     WHERE DATE_FORMAT(t.tanggal, '%Y-%m') = ?
     GROUP BY k.id, k.nama, k.jenis
     ORDER BY k.jenis ASC, total DESC`,
    [ym]
  );

  return {
    ym,
    saldoAwal,
    totalMasuk,
    totalKeluar,
    saldoAkhir: running,
    rows,
    kategoriRingkasan: katRows.map((r) => ({ ...r, total: Number(r.total || 0) }))
  };
}

async function getAssetSummary() {
  const [items] = await pool.query(
    `SELECT i.*,
            COALESCE((SELECT SUM(p.jumlah) FROM peminjaman p WHERE p.inventaris_id = i.id AND p.status = 'dipinjam'), 0) AS sedang_dipinjam,
            tk.kode_transaksi
     FROM inventaris i
     LEFT JOIN transaksi_kas tk ON tk.id = i.transaksi_id
     ORDER BY i.kode_barang ASC`
  );

  const counts = { baik: 0, 'rusak ringan': 0, 'rusak berat': 0, totalUnit: 0, totalJenis: items.length };
  const mapped = items.map((item) => {
    const jml = Number(item.jumlah || 0);
    const dipinjam = Number(item.sedang_dipinjam || 0);
    counts[item.kondisi] = (counts[item.kondisi] || 0) + jml;
    counts.totalUnit += jml;
    return {
      ...item,
      jumlah: jml,
      sedang_dipinjam: dipinjam,
      tersedia: Math.max(0, jml - dipinjam)
    };
  });

  return { items: mapped, counts };
}

async function getAvailableMonths() {
  const [rows] = await pool.query(
    "SELECT DISTINCT DATE_FORMAT(tanggal, '%Y-%m') AS ym FROM transaksi_kas ORDER BY ym DESC"
  );
  return rows.map((r) => r.ym);
}

module.exports = {
  getMonthlyCashSeries,
  getMonthlyLedger,
  getAssetSummary,
  getAvailableMonths
};
