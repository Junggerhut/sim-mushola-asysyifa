const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const {
  pool,
  formatRupiah,
  generateKodeTransaksi,
  generateKodeBarang,
  getSaldoSaatIni,
  logAudit
} = require('../db/pool');
const { getAvailableMonths } = require('../db/queries');
const { APPROVAL_THRESHOLD, requireAuth, requireRole, setFlash } = require('../middleware/auth');

const router = express.Router();

const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `nota-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    return cb(new Error('Format foto nota harus JPG, PNG, atau WEBP (maksimal 5 MB).'));
  }
});

function handleUpload(req, res, next) {
  upload.single('bukti_nota')(req, res, (err) => {
    if (err) {
      setFlash(req, 'error', err.message || 'Gagal mengunggah foto nota.');
      return res.redirect('/transaksi/keluar');
    }
    return next();
  });
}

// Daftar Transaksi Kas + Audit Trail
router.get('/transaksi', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  try {
    const months = await getAvailableMonths();
    const bulan = req.query.bulan !== undefined
      ? req.query.bulan
      : (months.includes('2026-11') ? '2026-11' : (months[0] || ''));
    const jenis = ['masuk', 'keluar'].includes(req.query.jenis) ? req.query.jenis : '';
    const kategoriId = /^\d+$/.test(req.query.kategori_id || '') ? req.query.kategori_id : '';
    const q = String(req.query.q || '').trim();

    const conditions = [];
    const params = [];

    if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
      conditions.push("DATE_FORMAT(t.tanggal, '%Y-%m') = ?");
      params.push(bulan);
    }
    if (jenis) {
      conditions.push('k.jenis = ?');
      params.push(jenis);
    }
    if (kategoriId) {
      conditions.push('t.kategori_id = ?');
      params.push(Number(kategoriId));
    }
    if (q) {
      conditions.push('(t.kode_transaksi LIKE ? OR t.keterangan LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [saldoInfo, [rows], [categories], [auditLogs]] = await Promise.all([
      getSaldoSaatIni(),
      pool.query(
        `SELECT t.*, k.nama AS kategori_nama, k.jenis, u.nama AS pencatat,
                (SELECT COUNT(*) FROM inventaris i WHERE i.transaksi_id = t.id) AS linked_aset_count
         FROM transaksi_kas t
         JOIN kategori_transaksi k ON k.id = t.kategori_id
         JOIN users u ON u.id = t.user_id
         ${whereSql}
         ORDER BY t.tanggal DESC, t.id DESC`,
        params
      ),
      pool.query('SELECT * FROM kategori_transaksi ORDER BY jenis ASC, nama ASC'),
      pool.query(
        `SELECT a.*, u.nama AS pelaku
         FROM audit_log a
         JOIN users u ON u.id = a.user_id
         WHERE a.tabel IN ('transaksi_kas', 'pengajuan')
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 8`
      )
    ]);

    let filterMasuk = 0;
    let filterKeluar = 0;
    for (const r of rows) {
      if (r.jenis === 'masuk') filterMasuk += Number(r.jumlah || 0);
      else filterKeluar += Number(r.jumlah || 0);
    }

    res.render('transaksi-list', {
      title: 'Transaksi Kas - Mushola Asy-Syifa',
      saldoInfo,
      months,
      filters: { bulan, jenis, kategoriId, q },
      rows,
      categories,
      filterMasuk,
      filterKeluar,
      auditLogs
    });
  } catch (err) {
    next(err);
  }
});

// UC02: Form & Simpan Kas Masuk
router.get('/transaksi/masuk', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  try {
    const [saldoInfo, [categories]] = await Promise.all([
      getSaldoSaatIni(),
      pool.query("SELECT * FROM kategori_transaksi WHERE jenis = 'masuk' ORDER BY nama ASC")
    ]);
    res.render('transaksi-masuk', {
      title: 'Catat Kas Masuk - Mushola Asy-Syifa',
      saldoInfo,
      categories,
      today: '2026-11-28',
      form: {}
    });
  } catch (err) {
    next(err);
  }
});

router.post('/transaksi/masuk', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const tanggal = String(req.body.tanggal || '').trim();
    const kategoriId = Number(req.body.kategori_id);
    const jumlah = Math.round(Number(req.body.jumlah));
    const keterangan = String(req.body.keterangan || '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !kategoriId || !Number.isFinite(jumlah) || jumlah <= 0 || !keterangan) {
      setFlash(req, 'error', 'Lengkapi tanggal, kategori, nominal lebih dari Rp 0, dan keterangan transaksi.');
      return res.redirect('/transaksi/masuk');
    }

    await conn.beginTransaction();
    const [katRows] = await conn.query(
      "SELECT id, nama FROM kategori_transaksi WHERE id = ? AND jenis = 'masuk'",
      [kategoriId]
    );
    if (katRows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Kategori kas masuk tidak valid.');
      return res.redirect('/transaksi/masuk');
    }

    const kode = await generateKodeTransaksi(conn, 'masuk', tanggal);
    const [result] = await conn.query(
      `INSERT INTO transaksi_kas (kode_transaksi, tanggal, kategori_id, pengajuan_id, jumlah, keterangan, bukti_nota, user_id)
       VALUES (?, ?, ?, NULL, ?, ?, NULL, ?)`,
      [kode, tanggal, kategoriId, jumlah, keterangan, req.session.user.id]
    );

    await logAudit(conn, {
      tabel: 'transaksi_kas',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `${kode}: ${keterangan} (${formatRupiah(jumlah)})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Kas masuk ${kode} sebesar ${formatRupiah(jumlah)} berhasil dicatat.`);
    return res.redirect('/transaksi');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

// UC03 + UC09: Form & Simpan Kas Keluar (+ Opsional Tambah Aset Inventaris)
router.get('/transaksi/keluar', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  try {
    const [saldoInfo, [categories], [approvedPengajuan]] = await Promise.all([
      getSaldoSaatIni(),
      pool.query("SELECT * FROM kategori_transaksi WHERE jenis = 'keluar' ORDER BY nama ASC"),
      pool.query(
        `SELECT p.*, u.nama AS pengaju_nama
         FROM pengajuan p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN transaksi_kas t ON t.pengajuan_id = p.id
         WHERE p.status = 'disetujui' AND t.id IS NULL
         ORDER BY p.tanggal DESC, p.id DESC`
      )
    ]);

    const prefillId = /^\d+$/.test(req.query.pengajuan_id || '') ? Number(req.query.pengajuan_id) : null;
    const prefillRow = approvedPengajuan.find((p) => p.id === prefillId) || null;

    res.render('transaksi-keluar', {
      title: 'Catat Kas Keluar - Mushola Asy-Syifa',
      saldoInfo,
      categories,
      approvedPengajuan,
      prefillRow,
      today: '2026-11-28'
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/transaksi/keluar',
  requireAuth,
  requireRole('ketua', 'bendahara'),
  handleUpload,
  async (req, res, next) => {
    const conn = await pool.getConnection();
    const uploadedPath = req.file ? `/uploads/${req.file.filename}` : null;

    const cleanupUpload = () => {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    };

    try {
      const tanggal = String(req.body.tanggal || '').trim();
      const kategoriId = Number(req.body.kategori_id);
      const jumlah = Math.round(Number(req.body.jumlah));
      const keterangan = String(req.body.keterangan || '').trim();
      const pengajuanIdRaw = String(req.body.pengajuan_id || '').trim();
      const pengajuanId = /^\d+$/.test(pengajuanIdRaw) ? Number(pengajuanIdRaw) : null;
      const isPembelianAset = req.body.is_pembelian_aset === '1';

      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !kategoriId || !Number.isFinite(jumlah) || jumlah <= 0 || !keterangan) {
        cleanupUpload();
        setFlash(req, 'error', 'Lengkapi tanggal, kategori, nominal lebih dari Rp 0, dan keterangan pengeluaran.');
        return res.redirect('/transaksi/keluar');
      }

      if (jumlah > APPROVAL_THRESHOLD && !pengajuanId) {
        cleanupUpload();
        setFlash(
          req,
          'error',
          `Pengeluaran di atas ${formatRupiah(APPROVAL_THRESHOLD)} wajib memilih pengajuan yang sudah disetujui Ketua Takmir.`
        );
        return res.redirect('/transaksi/keluar');
      }

      const namaBarang = String(req.body.nama_barang || '').trim();
      const jumlahAset = Math.round(Number(req.body.jumlah_aset || 0));
      const tahunPerolehan = Number(req.body.tahun_perolehan || tanggal.slice(0, 4));
      const lokasi = String(req.body.lokasi || '').trim();

      if (isPembelianAset && (!namaBarang || jumlahAset <= 0 || !lokasi || tahunPerolehan < 2000 || tahunPerolehan > 2100)) {
        cleanupUpload();
        setFlash(req, 'error', 'Karena opsi pembelian aset dicentang, lengkapi nama barang, jumlah unit, tahun, dan lokasi.');
        return res.redirect('/transaksi/keluar');
      }

      await conn.beginTransaction();

      const [katRows] = await conn.query(
        "SELECT id FROM kategori_transaksi WHERE id = ? AND jenis = 'keluar'",
        [kategoriId]
      );
      if (katRows.length === 0) {
        await conn.rollback();
        cleanupUpload();
        setFlash(req, 'error', 'Kategori kas keluar tidak valid.');
        return res.redirect('/transaksi/keluar');
      }

      const saldoInfo = await getSaldoSaatIni(conn);
      if (jumlah > saldoInfo.saldo) {
        await conn.rollback();
        cleanupUpload();
        setFlash(
          req,
          'error',
          `Saldo kas tidak mencukupi. Saldo saat ini ${formatRupiah(saldoInfo.saldo)}, sedangkan pengeluaran ${formatRupiah(jumlah)}.`
        );
        return res.redirect('/transaksi/keluar');
      }

      if (pengajuanId) {
        const [pgRows] = await conn.query(
          `SELECT p.id, p.status, t.id AS realized_tx_id
           FROM pengajuan p
           LEFT JOIN transaksi_kas t ON t.pengajuan_id = p.id
           WHERE p.id = ? FOR UPDATE`,
          [pengajuanId]
        );
        if (pgRows.length === 0 || pgRows[0].status !== 'disetujui') {
          await conn.rollback();
          cleanupUpload();
          setFlash(req, 'error', 'Pengajuan terkait belum berstatus Disetujui.');
          return res.redirect('/transaksi/keluar');
        }
        if (pgRows[0].realized_tx_id) {
          await conn.rollback();
          cleanupUpload();
          setFlash(req, 'error', 'Pengajuan tersebut sudah pernah direalisasikan ke transaksi kas keluar.');
          return res.redirect('/transaksi/keluar');
        }
      }

      const kode = await generateKodeTransaksi(conn, 'keluar', tanggal);
      const [txResult] = await conn.query(
        `INSERT INTO transaksi_kas (kode_transaksi, tanggal, kategori_id, pengajuan_id, jumlah, keterangan, bukti_nota, user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [kode, tanggal, kategoriId, pengajuanId, jumlah, keterangan, uploadedPath, req.session.user.id]
      );
      const transaksiId = txResult.insertId;

      await logAudit(conn, {
        tabel: 'transaksi_kas',
        recordId: transaksiId,
        aksi: 'tambah',
        ringkasan: `${kode}: ${keterangan} (${formatRupiah(jumlah)})`,
        userId: req.session.user.id
      });

      let invNotice = '';
      if (isPembelianAset) {
        const kodeBarang = await generateKodeBarang(conn);
        const [invResult] = await conn.query(
          `INSERT INTO inventaris (kode_barang, nama_barang, jumlah, tahun_perolehan, sumber, kondisi, lokasi, transaksi_id)
           VALUES (?, ?, ?, ?, 'beli', 'baik', ?, ?)`,
          [kodeBarang, namaBarang, jumlahAset, tahunPerolehan, lokasi, transaksiId]
        );
        await logAudit(conn, {
          tabel: 'inventaris',
          recordId: invResult.insertId,
          aksi: 'tambah',
          ringkasan: `${kodeBarang}: ${namaBarang} (${jumlahAset} unit) ditautkan ke ${kode}`,
          userId: req.session.user.id
        });
        invNotice = ` dan aset ${kodeBarang} (${namaBarang}) otomatis ditambahkan ke inventaris`;
      }

      await conn.commit();
      setFlash(req, 'success', `Kas keluar ${kode} sebesar ${formatRupiah(jumlah)} berhasil disimpan${invNotice}.`);
      return res.redirect('/transaksi');
    } catch (err) {
      await conn.rollback();
      cleanupUpload();
      return next(err);
    } finally {
      conn.release();
    }
  }
);

// Edit keterangan/tanggal transaksi (dengan audit trail)
router.post('/transaksi/:id/edit', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const tanggal = String(req.body.tanggal || '').trim();
    const keterangan = String(req.body.keterangan || '').trim();
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !keterangan) {
      setFlash(req, 'error', 'Tanggal dan keterangan tidak boleh kosong.');
      return res.redirect('/transaksi');
    }

    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT kode_transaksi, keterangan FROM transaksi_kas WHERE id = ?', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Transaksi tidak ditemukan.');
      return res.redirect('/transaksi');
    }

    await conn.query('UPDATE transaksi_kas SET tanggal = ?, keterangan = ? WHERE id = ?', [tanggal, keterangan, id]);
    await logAudit(conn, {
      tabel: 'transaksi_kas',
      recordId: id,
      aksi: 'ubah',
      ringkasan: `Ubah ${existing[0].kode_transaksi}: "${existing[0].keterangan}" -> "${keterangan}"`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Transaksi ${existing[0].kode_transaksi} berhasil diperbarui.`);
    return res.redirect('/transaksi');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

router.post('/transaksi/:id/delete', requireAuth, requireRole('ketua', 'bendahara'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT kode_transaksi, jumlah FROM transaksi_kas WHERE id = ?', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Transaksi tidak ditemukan.');
      return res.redirect('/transaksi');
    }

    const [linked] = await conn.query('SELECT kode_barang FROM inventaris WHERE transaksi_id = ? LIMIT 1', [id]);
    if (linked.length > 0) {
      await conn.rollback();
      setFlash(
        req,
        'error',
        `Transaksi ${existing[0].kode_transaksi} terhubung dengan aset ${linked[0].kode_barang} sehingga tidak dapat dihapus langsung.`
      );
      return res.redirect('/transaksi');
    }

    await conn.query('DELETE FROM transaksi_kas WHERE id = ?', [id]);
    await logAudit(conn, {
      tabel: 'transaksi_kas',
      recordId: id,
      aksi: 'hapus',
      ringkasan: `Hapus ${existing[0].kode_transaksi} (${formatRupiah(existing[0].jumlah)})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Transaksi ${existing[0].kode_transaksi} dihapus dan tercatat di riwayat audit.`);
    return res.redirect('/transaksi');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
