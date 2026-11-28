const express = require('express');
const { pool, formatRupiah, generateKodeBarang, logAudit } = require('../db/pool');
const { getAssetSummary } = require('../db/queries');
const { requireAuth, requireRole, setFlash } = require('../middleware/auth');

const router = express.Router();

const KONDISI_VALID = ['baik', 'rusak ringan', 'rusak berat'];
const SUMBER_VALID = ['beli', 'wakaf'];

// UC09 & UC11: Daftar Aset Inventaris & Riwayat Perawatan
router.get('/inventaris', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const kondisi = KONDISI_VALID.includes(req.query.kondisi) ? req.query.kondisi : '';
    const sumber = SUMBER_VALID.includes(req.query.sumber) ? req.query.sumber : '';

    const [assets, [perawatanRows]] = await Promise.all([
      getAssetSummary(),
      pool.query(
        `SELECT pr.*, i.kode_barang, i.nama_barang
         FROM perawatan pr
         JOIN inventaris i ON i.id = pr.inventaris_id
         ORDER BY pr.tanggal DESC, pr.id DESC
         LIMIT 20`
      )
    ]);

    const filteredItems = assets.items.filter((item) => {
      if (kondisi && item.kondisi !== kondisi) return false;
      if (sumber && item.sumber !== sumber) return false;
      if (q) {
        const hay = `${item.kode_barang} ${item.nama_barang} ${item.lokasi}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.render('inventaris', {
      title: 'Data Inventaris Aset - Mushola Asy-Syifa',
      counts: assets.counts,
      items: filteredItems,
      allItems: assets.items,
      perawatanRows,
      filters: { q: req.query.q || '', kondisi, sumber },
      today: '2026-11-28'
    });
  } catch (err) {
    next(err);
  }
});

// UC09: Tambah Aset (Wakaf / Inventaris Langsung)
router.post('/inventaris', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const namaBarang = String(req.body.nama_barang || '').trim();
    const jumlah = Math.round(Number(req.body.jumlah));
    const tahunPerolehan = Number(req.body.tahun_perolehan);
    const sumber = SUMBER_VALID.includes(req.body.sumber) ? req.body.sumber : 'wakaf';
    const kondisi = KONDISI_VALID.includes(req.body.kondisi) ? req.body.kondisi : 'baik';
    const lokasi = String(req.body.lokasi || '').trim();

    if (!namaBarang || !Number.isFinite(jumlah) || jumlah <= 0 || !lokasi || tahunPerolehan < 1990 || tahunPerolehan > 2100) {
      setFlash(req, 'error', 'Lengkapi nama barang, jumlah unit (> 0), tahun perolehan, dan lokasi penempatan.');
      return res.redirect('/inventaris');
    }

    await conn.beginTransaction();
    const kodeBarang = await generateKodeBarang(conn);
    const [result] = await conn.query(
      `INSERT INTO inventaris (kode_barang, nama_barang, jumlah, tahun_perolehan, sumber, kondisi, lokasi, transaksi_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      [kodeBarang, namaBarang, jumlah, tahunPerolehan, sumber, kondisi, lokasi]
    );
    await logAudit(conn, {
      tabel: 'inventaris',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `${kodeBarang}: ${namaBarang} (${jumlah} unit, ${sumber})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Aset ${kodeBarang} (${namaBarang}) berhasil ditambahkan.`);
    return res.redirect('/inventaris');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

// UC09: Ubah Data / Kondisi Aset
router.post('/inventaris/:id/edit', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const namaBarang = String(req.body.nama_barang || '').trim();
    const jumlah = Math.round(Number(req.body.jumlah));
    const tahunPerolehan = Number(req.body.tahun_perolehan);
    const kondisi = KONDISI_VALID.includes(req.body.kondisi) ? req.body.kondisi : null;
    const lokasi = String(req.body.lokasi || '').trim();

    if (!id || !namaBarang || !Number.isFinite(jumlah) || jumlah <= 0 || !kondisi || !lokasi) {
      setFlash(req, 'error', 'Data perubahan aset tidak lengkap atau tidak valid.');
      return res.redirect('/inventaris');
    }

    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT kode_barang FROM inventaris WHERE id = ? FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Aset tidak ditemukan.');
      return res.redirect('/inventaris');
    }

    const [loaned] = await conn.query(
      "SELECT COALESCE(SUM(jumlah), 0) AS total_dipinjam FROM peminjaman WHERE inventaris_id = ? AND status = 'dipinjam'",
      [id]
    );
    if (jumlah < Number(loaned[0].total_dipinjam || 0)) {
      await conn.rollback();
      setFlash(req, 'error', `Jumlah total tidak boleh lebih kecil dari unit yang sedang dipinjam (${loaned[0].total_dipinjam} unit).`);
      return res.redirect('/inventaris');
    }

    await conn.query(
      'UPDATE inventaris SET nama_barang = ?, jumlah = ?, tahun_perolehan = ?, kondisi = ?, lokasi = ? WHERE id = ?',
      [namaBarang, jumlah, tahunPerolehan, kondisi, lokasi, id]
    );
    await logAudit(conn, {
      tabel: 'inventaris',
      recordId: id,
      aksi: 'ubah',
      ringkasan: `Perbarui ${existing[0].kode_barang} (${namaBarang}, kondisi: ${kondisi})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Data aset ${existing[0].kode_barang} berhasil diperbarui.`);
    return res.redirect('/inventaris');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

// UC11: Catat Perawatan / Perbaikan Aset
router.post('/inventaris/:id/perawatan', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const tanggal = String(req.body.tanggal || '').trim();
    const keterangan = String(req.body.keterangan || '').trim();
    const biaya = Math.round(Number(req.body.biaya || 0));
    const kondisiBaru = KONDISI_VALID.includes(req.body.kondisi_sesudah) ? req.body.kondisi_sesudah : null;

    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !keterangan || !Number.isFinite(biaya) || biaya < 0) {
      setFlash(req, 'error', 'Lengkapi tanggal, uraian perawatan, dan biaya (minimal Rp 0).');
      return res.redirect('/inventaris');
    }

    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT kode_barang, nama_barang FROM inventaris WHERE id = ? FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Aset tidak ditemukan.');
      return res.redirect('/inventaris');
    }

    const [result] = await conn.query(
      'INSERT INTO perawatan (inventaris_id, tanggal, keterangan, biaya) VALUES (?, ?, ?, ?)',
      [id, tanggal, keterangan, biaya]
    );

    if (kondisiBaru) {
      await conn.query('UPDATE inventaris SET kondisi = ? WHERE id = ?', [kondisiBaru, id]);
    }

    await logAudit(conn, {
      tabel: 'perawatan',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `Perawatan ${existing[0].kode_barang} (${existing[0].nama_barang}): ${formatRupiah(biaya)}`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Riwayat perawatan untuk ${existing[0].kode_barang} berhasil dicatat.`);
    return res.redirect('/inventaris');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
