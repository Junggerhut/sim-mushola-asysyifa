const express = require('express');
const { pool, formatRupiah, logAudit } = require('../db/pool');
const { requireAuth, requireRole, setFlash } = require('../middleware/auth');

const router = express.Router();

// UC04 & UC08: Daftar Pengajuan & Persetujuan Pengeluaran
router.get('/pengajuan', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  try {
    const statusFilter = ['menunggu', 'disetujui', 'ditolak'].includes(req.query.status) ? req.query.status : 'semua';
    const whereSql = statusFilter === 'semua' ? '' : 'WHERE p.status = ?';
    const params = statusFilter === 'semua' ? [] : [statusFilter];

    const [rows] = await pool.query(
      `SELECT p.*,
              u_req.nama AS pengaju_nama,
              u_app.nama AS penyetuju_nama,
              t.id AS transaksi_id,
              t.kode_transaksi
       FROM pengajuan p
       JOIN users u_req ON u_req.id = p.user_id
       LEFT JOIN users u_app ON u_app.id = p.disetujui_oleh
       LEFT JOIN transaksi_kas t ON t.pengajuan_id = p.id
       ${whereSql}
       ORDER BY FIELD(p.status, 'menunggu', 'disetujui', 'ditolak'), p.tanggal DESC, p.id DESC`,
      params
    );

    res.render('pengajuan', {
      title: 'Persetujuan Pengeluaran - Mushola Asy-Syifa',
      statusFilter,
      rows,
      today: '2026-11-28'
    });
  } catch (err) {
    next(err);
  }
});

// UC08: Ajukan Kebutuhan Pengeluaran
router.post('/pengajuan', requireAuth, requireRole('ketua', 'bendahara', 'marbot'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const tanggal = String(req.body.tanggal || '').trim();
    const keperluan = String(req.body.keperluan || '').trim();
    const perkiraanBiaya = Math.round(Number(req.body.perkiraan_biaya));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !keperluan || !Number.isFinite(perkiraanBiaya) || perkiraanBiaya <= 0) {
      setFlash(req, 'error', 'Lengkapi tanggal, uraian keperluan, dan perkiraan biaya lebih dari Rp 0.');
      return res.redirect('/pengajuan');
    }

    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO pengajuan (user_id, tanggal, keperluan, perkiraan_biaya, status)
       VALUES (?, ?, ?, ?, 'menunggu')`,
      [req.session.user.id, tanggal, keperluan, perkiraanBiaya]
    );
    await logAudit(conn, {
      tabel: 'pengajuan',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `Pengajuan baru: ${keperluan} (${formatRupiah(perkiraanBiaya)})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', 'Pengajuan kebutuhan berhasil dikirim dan menunggu keputusan Ketua Takmir.');
    return res.redirect('/pengajuan');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

// UC04: Ketua Takmir menyetujui atau menolak pengajuan
router.post('/pengajuan/:id/keputusan', requireAuth, requireRole('ketua'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const keputusan = req.body.keputusan === 'disetujui' ? 'disetujui' : (req.body.keputusan === 'ditolak' ? 'ditolak' : null);

    if (!id || !keputusan) {
      setFlash(req, 'error', 'Keputusan tidak valid.');
      return res.redirect('/pengajuan');
    }

    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM pengajuan WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Data pengajuan tidak ditemukan.');
      return res.redirect('/pengajuan');
    }
    if (rows[0].status !== 'menunggu') {
      await conn.rollback();
      setFlash(req, 'error', 'Pengajuan ini sudah diputuskan sebelumnya.');
      return res.redirect('/pengajuan');
    }

    await conn.query(
      'UPDATE pengajuan SET status = ?, disetujui_oleh = ?, tgl_keputusan = CURDATE() WHERE id = ?',
      [keputusan, req.session.user.id, id]
    );
    await logAudit(conn, {
      tabel: 'pengajuan',
      recordId: id,
      aksi: keputusan === 'disetujui' ? 'setuju' : 'tolak',
      ringkasan: `${keputusan === 'disetujui' ? 'Menyetujui' : 'Menolak'} pengajuan: ${rows[0].keperluan}`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(
      req,
      'success',
      `Pengajuan "${rows[0].keperluan}" telah ${keputusan === 'disetujui' ? 'disetujui' : 'ditolak'}.`
    );
    return res.redirect('/pengajuan');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
