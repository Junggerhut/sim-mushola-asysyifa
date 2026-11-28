const express = require('express');
const { pool } = require('../db/pool');
const { getMonthlyLedger, getAssetSummary, getAvailableMonths } = require('../db/queries');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// UC06: 3 Laporan Resmi Siap Cetak / PDF
router.get('/laporan', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  try {
    const months = await getAvailableMonths();
    const defaultYm = months.includes('2026-11') ? '2026-11' : (months[0] || '2026-11');
    const selectedYm = /^\d{4}-\d{2}$/.test(req.query.bulan || '') ? req.query.bulan : defaultYm;

    const allowedTabs = req.session.user.role === 'marbot' ? ['aset', 'peminjaman'] : ['kas', 'aset', 'peminjaman'];
    const defaultTab = req.session.user.role === 'marbot' ? 'peminjaman' : 'kas';
    const tab = allowedTabs.includes(req.query.tab) ? req.query.tab : defaultTab;

    const [ledger, assets, [peminjamanRows], [ketuaRows], [bendaharaRows]] = await Promise.all([
      getMonthlyLedger(selectedYm),
      getAssetSummary(),
      pool.query(
        `SELECT pm.*, i.kode_barang, i.nama_barang
         FROM peminjaman pm
         JOIN inventaris i ON i.id = pm.inventaris_id
         WHERE DATE_FORMAT(pm.tgl_pinjam, '%Y-%m') = ?
         ORDER BY pm.tgl_pinjam ASC, pm.id ASC`,
        [selectedYm]
      ),
      pool.query("SELECT nama FROM users WHERE role = 'ketua' AND aktif = 1 ORDER BY id ASC LIMIT 1"),
      pool.query("SELECT nama FROM users WHERE role = 'bendahara' AND aktif = 1 ORDER BY id ASC LIMIT 1")
    ]);

    const loanStats = {
      total: peminjamanRows.length,
      dikembalikan: peminjamanRows.filter((r) => r.status === 'dikembalikan').length,
      dipinjam: peminjamanRows.filter((r) => r.status === 'dipinjam').length
    };

    res.render('laporan', {
      title: 'Laporan Manajemen - Mushola Asy-Syifa',
      tab,
      allowedTabs,
      months,
      selectedYm,
      ledger,
      assets,
      peminjamanRows,
      loanStats,
      ketuaNama: ketuaRows[0] ? ketuaRows[0].nama : 'Ahmad Romdhoni',
      bendaharaNama: bendaharaRows[0] ? bendaharaRows[0].nama : 'Siti Aminah'
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
