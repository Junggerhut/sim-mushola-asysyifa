const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, logAudit } = require('../db/pool');
const { requireAuth, requireRole, setFlash } = require('../middleware/auth');

const router = express.Router();

const VALID_ROLES = ['ketua', 'bendahara', 'marbot'];

// UC07: Kelola Pengguna (Ketua Takmir saja)
router.get('/users', requireAuth, requireRole('ketua'), async (req, res, next) => {
  try {
    const [users] = await pool.query(
      'SELECT id, nama, username, role, aktif FROM users ORDER BY FIELD(role, "ketua", "bendahara", "marbot"), nama ASC'
    );
    res.render('users', {
      title: 'Kelola Pengguna - Mushola Asy-Syifa',
      users
    });
  } catch (err) {
    next(err);
  }
});

router.get('/users/baru', requireAuth, requireRole('ketua'), (req, res) => {
  res.render('users-baru', {
    title: 'Tambah Akun Pengurus - Mushola Asy-Syifa'
  });
});

router.post('/users', requireAuth, requireRole('ketua'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const nama = String(req.body.nama || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const role = VALID_ROLES.includes(req.body.role) ? req.body.role : null;

    if (!nama || !/^[a-z0-9_.-]{3,30}$/.test(username) || password.length < 6 || !role) {
      setFlash(
        req,
        'error',
        'Isi nama lengkap, username (3-30 huruf kecil/angka), kata sandi minimal 6 karakter, dan peran yang valid.'
      );
      return res.redirect('/users');
    }

    await conn.beginTransaction();
    const [dup] = await conn.query('SELECT id FROM users WHERE username = ?', [username]);
    if (dup.length > 0) {
      await conn.rollback();
      setFlash(req, 'error', `Username "${username}" sudah digunakan.`);
      return res.redirect('/users');
    }

    const hash = await bcrypt.hash(password, 10);
    const [result] = await conn.query(
      'INSERT INTO users (nama, username, password, role, aktif) VALUES (?, ?, ?, ?, 1)',
      [nama, username, hash, role]
    );
    await logAudit(conn, {
      tabel: 'users',
      recordId: result.insertId,
      aksi: 'tambah',
      ringkasan: `Tambah akun pengurus ${nama} (${username}, ${role})`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Akun pengurus "${nama}" berhasil dibuat.`);
    return res.redirect('/users');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

router.post('/users/:id/toggle', requireAuth, requireRole('ketua'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    if (id === req.session.user.id) {
      setFlash(req, 'error', 'Anda tidak dapat menonaktifkan akun yang sedang digunakan.');
      return res.redirect('/users');
    }

    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id, nama, aktif FROM users WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Pengguna tidak ditemukan.');
      return res.redirect('/users');
    }

    const nextAktif = rows[0].aktif ? 0 : 1;
    await conn.query('UPDATE users SET aktif = ? WHERE id = ?', [nextAktif, id]);
    await logAudit(conn, {
      tabel: 'users',
      recordId: id,
      aksi: 'ubah',
      ringkasan: `${nextAktif ? 'Aktifkan' : 'Nonaktifkan'} akun ${rows[0].nama}`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Status akun "${rows[0].nama}" diubah menjadi ${nextAktif ? 'Aktif' : 'Nonaktif'}.`);
    return res.redirect('/users');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

router.post('/users/:id/reset-password', requireAuth, requireRole('ketua'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const password = String(req.body.password || '');
    if (password.length < 6) {
      setFlash(req, 'error', 'Kata sandi baru minimal 6 karakter.');
      return res.redirect('/users');
    }

    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id, nama FROM users WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) {
      await conn.rollback();
      setFlash(req, 'error', 'Pengguna tidak ditemukan.');
      return res.redirect('/users');
    }

    const hash = await bcrypt.hash(password, 10);
    await conn.query('UPDATE users SET password = ? WHERE id = ?', [hash, id]);
    await logAudit(conn, {
      tabel: 'users',
      recordId: id,
      aksi: 'ubah',
      ringkasan: `Reset kata sandi akun ${rows[0].nama}`,
      userId: req.session.user.id
    });

    await conn.commit();
    setFlash(req, 'success', `Kata sandi akun "${rows[0].nama}" berhasil diperbarui.`);
    return res.redirect('/users');
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
