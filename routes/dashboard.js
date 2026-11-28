const express = require('express');
const { pool, getSaldoSaatIni } = require('../db/pool');
const { getMonthlyCashSeries, getMonthlyLedger, getAssetSummary, getAvailableMonths } = require('../db/queries');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// UC05: Dasbor (Ketua Takmir & Bendahara)
router.get('/dashboard', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  try {
    const months = await getAvailableMonths();
    const activeYm = months.includes('2026-11') ? '2026-11' : (months[0] || '2026-11');

    const [
      saldoInfo,
      ledger,
      series,
      assets,
      [pendingPengajuan],
      [activeLoans],
      [recentTx]
    ] = await Promise.all([
      getSaldoSaatIni(),
      getMonthlyLedger(activeYm),
      getMonthlyCashSeries(6, activeYm),
      getAssetSummary(),
      pool.query(
        `SELECT p.*, u.nama AS pengaju_nama
         FROM pengajuan p
         JOIN users u ON u.id = p.user_id
         WHERE p.status = 'menunggu'
         ORDER BY p.tanggal ASC, p.id ASC`
      ),
      pool.query(
        `SELECT pm.*, i.kode_barang, i.nama_barang
         FROM peminjaman pm
         JOIN inventaris i ON i.id = pm.inventaris_id
         WHERE pm.status = 'dipinjam'
         ORDER BY pm.tgl_kembali_rencana ASC`
      ),
      pool.query(
        `SELECT t.id, t.kode_transaksi, t.tanggal, t.jumlah, t.keterangan,
                k.nama AS kategori_nama, k.jenis, u.nama AS pencatat
         FROM transaksi_kas t
         JOIN kategori_transaksi k ON k.id = t.kategori_id
         JOIN users u ON u.id = t.user_id
         ORDER BY t.tanggal DESC, t.id DESC
         LIMIT 6`
      )
    ]);

    const perluPerawatan = assets.items.filter((i) => i.kondisi !== 'baik');

    res.render('dashboard', {
      title: 'Dasbor Pengurus - Mushola Asy-Syifa',
      activeYm,
      saldoInfo,
      ledger,
      series,
      assets,
      pendingPengajuan,
      activeLoans,
      perluPerawatan,
      recentTx
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
