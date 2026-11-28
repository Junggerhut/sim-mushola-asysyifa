const express = require('express');
const { pool, logAudit } = require('../db/pool');
const { getAssetSummary } = require('../db/queries');
const { requireAuth, requireRole, setFlash } = require('../middleware/auth');

const router = express.Router();

const KONDISI_VALID = ['baik', 'rusak ringan', 'rusak berat'];

// UC10: Peminjaman & Pengembalian Aset
router.get('/peminjaman', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  try {
    const [[activeLoans], [historyLoans]] = await Promise.all([
      pool.query(
        `SELECT pm.*, i.kode_barang, i.nama_barang, i.lokasi, u.nama AS petugas_nama
         FROM peminjaman pm
         JOIN inventaris i ON i.id = pm.inventaris_id
         JOIN users u ON u.id = pm.user_id
         WHERE pm.status = 'dipinjam'
         ORDER BY pm.tgl_kembali_rencana ASC, pm.id DESC`
      ),
      pool.query(
        `SELECT pm.*, i.kode_barang, i.nama_barang, u.nama AS petugas_nama
         FROM peminjaman pm
         JOIN inventaris i ON i.id = pm.inventaris_id
         JOIN users u ON u.id = pm.user_id
         WHERE pm.status = 'dikembalikan'
         ORDER BY pm.tgl_kembali DESC, pm.id DESC
         LIMIT 25`
      )
    ]);

    res.render('peminjaman', {
      title: 'Peminjaman Aset - Mushola Asy-Syifa',
      activeLoans,
      historyLoans,
      today: '2026-11-28'
    });
  } catch (err) {
    next(err);
  }
});

// Halaman terpisah form Catat Peminjaman Baru
router.get('/peminjaman/baru', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  try {
    const assets = await getAssetSummary();
    const availableAssets = assets.items.filter((a) => a.tersedia > 0);
    res.render('peminjaman-baru', {
      title: 'Catat Peminjaman Baru - Mushola Asy-Syifa',
      availableAssets,
      today: '2026-11-28'
    });
  } catch (err) {
    next(err);
  }
});

// UC10: Catat Peminjaman Baru (stok dicek agar tidak melebihi tersedia)
router.post('/peminjaman', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const inventarisId = Number(req.body.inventaris_id);
    const peminjam = String(req.body.peminjam || '').trim();
    const kontak = String(req.body.kontak || '').trim();
    const jumlah = Math.round(Number(req.body.jumlah));
    const tglPinjam = String(req.body.tgl_pinjam || '').trim();
    const tglKembaliRencana = String(req.body.tgl_kembali_rencana || '').trim();
    const catatan = String(req.body.catatan || '').trim() || null;

    if (
      !inventarisId ||
      !peminjam ||
      !kontak ||
      !Number.isFinite(jumlah) ||
      jumlah <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(tglPinjam) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(tglKembaliRencana)
    ) {
      setFlash(req, 'error', 'Lengkapi barang, nama peminjam, kontak, jumlah unit (> 0), dan tanggal pinjam/kembali.');
      return res.redirect('/peminjaman');
    }

    if (tglKembaliRencana < tglPinjam) {
      setFlash(req, 'error', 'Rencana tanggal kembali tidak boleh lebih awal dari tanggal pinjam.');
      return res.redirect('/peminjaman');
    }

    await conn.beginTransaction();
    const [invRows] = await conn.query(
      'SELECT id, kode_barang, nama_barang, jumlah FROM inventaris WHERE id = ? FOR UPDATE',
      [inventarisId]
    );
    if (invRows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Barang inventaris tidak ditemukan.');
      return res.redirect('/peminjaman');
    }

    const [loanRows] = await conn.query(
      "SELECT COALESCE(SUM(jumlah), 0) AS sedang_dipinjam FROM peminjaman WHERE inventaris_id = ? AND status = 'dipinjam' FOR UPDATE",
      [inventarisId]
    );
    const stokTersedia = Number(invRows[0].jumlah) - Number(loanRows[0].sedang_dipinjam || 0);

    if (jumlah > stokTersedia) {
      await conn.rollback();
      setFlash(
        req,
        'error',
        `Stok ${invRows[0].nama_barang} tidak mencukupi. Tersedia saat ini: ${stokTersedia} unit.`
      );
      return res.redirect('/peminjaman');
    }

    const [result] = await conn.query(
      `INSERT INTO peminjaman (inventaris_id, user_id, peminjam, kontak, jumlah, tgl_pinjam, tgl_kembali_rencana, status, catatan)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'dipinjam', ?)`,
      [inventarisId, req.session.user.id, peminjam, kontak, jumlah, tglPinjam, tglKembaliRencana, catatan]
    );

    await logAudit(conn, {
      tabel: 'peminjaman',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `Pinjam ${invRows[0].kode_barang} (${jumlah} unit) oleh ${peminjam}`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Peminjaman ${invRows[0].nama_barang} (${jumlah} unit) oleh ${peminjam} berhasil dicatat.`);
    return res.redirect('/peminjaman');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

// UC10: Pengembalian & Pemeriksaan Kondisi Barang
router.post('/peminjaman/:id/kembali', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const tglKembali = String(req.body.tgl_kembali || '').trim();
    const kondisiKembali = KONDISI_VALID.includes(req.body.kondisi_kembali) ? req.body.kondisi_kembali : null;
    const catatan = String(req.body.catatan || '').trim() || null;

    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(tglKembali) || !kondisiKembali) {
      setFlash(req, 'error', 'Tanggal pengembalian dan kondisi barang saat kembali wajib diisi.');
      return res.redirect('/peminjaman');
    }

    await conn.beginTransaction();
    const [pmRows] = await conn.query(
      `SELECT pm.*, i.kode_barang, i.nama_barang
       FROM peminjaman pm
       JOIN inventaris i ON i.id = pm.inventaris_id
       WHERE pm.id = ? FOR UPDATE`,
      [id]
    );
    if (pmRows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Data peminjaman tidak ditemukan.');
      return res.redirect('/peminjaman');
    }
    if (pmRows[0].status === 'dikembalikan') {
      await conn.rollback();
      setFlash(req, 'error', 'Peminjaman ini sudah dicatat dikembalikan.');
      return res.redirect('/peminjaman');
    }

    await conn.query(
      `UPDATE peminjaman
       SET status = 'dikembalikan', tgl_kembali = ?, kondisi_kembali = ?, catatan = COALESCE(?, catatan)
       WHERE id = ?`,
      [tglKembali, kondisiKembali, catatan, id]
    );

    let extraNotice = '';
    if (kondisiKembali !== 'baik') {
      await conn.query('UPDATE inventaris SET kondisi = ? WHERE id = ?', [kondisiKembali, pmRows[0].inventaris_id]);
      extraNotice = ` Status aset otomatis ditandai "${kondisiKembali}" pada daftar Perlu Perawatan.`;
    }

    await logAudit(conn, {
      tabel: 'peminjaman',
      recordId: id,
      aksi: 'ubah',
      ringkasan: `Kembali ${pmRows[0].kode_barang} dari ${pmRows[0].peminjam} (kondisi: ${kondisiKembali})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(
      req,
      'success',
      `Pengembalian ${pmRows[0].nama_barang} dari ${pmRows[0].peminjam} telah dicatat.${extraNotice}`
    );
    return res.redirect('/peminjaman');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
