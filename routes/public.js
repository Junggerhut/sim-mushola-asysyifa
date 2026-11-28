const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, getSaldoSaatIni } = require('../db/pool');
const { getMonthlyCashSeries, getMonthlyLedger, getAssetSummary, getAvailableMonths } = require('../db/queries');
const { getHomePathForRole, setFlash } = require('../middleware/auth');

const router = express.Router();

// UC12: Halaman Laporan Publik (Tanpa Login, tanpa data pribadi donatur)
router.get('/', async (req, res, next) => {
  try {
    const months = await getAvailableMonths();
    const defaultYm = months.includes('2026-11') ? '2026-11' : (months[0] || '2026-11');
    const selectedYm = /^\d{4}-\d{2}$/.test(req.query.bulan || '') ? req.query.bulan : defaultYm;

    const [saldoInfo, ledger, series, assets] = await Promise.all([
      getSaldoSaatIni(),
      getMonthlyLedger(selectedYm),
      getMonthlyCashSeries(6, selectedYm),
      getAssetSummary()
    ]);

    const pengeluaranList = ledger.rows.filter((r) => r.jenis === 'keluar');

    res.render('public-report', {
      title: 'Transparansi Kas & Aset - Mushola Asy-Syifa',
      months,
      selectedYm,
      saldoInfo,
      ledger,
      series,
      pengeluaranList,
      assets
    });
  } catch (err) {
    next(err);
  }
});

// UC01: Login & Logout
router.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect(getHomePathForRole(req.session.user.role));
  }
  return res.render('login', {
    title: 'Masuk Pengurus - Mushola Asy-Syifa',
    usernameInput: ''
  });
});

router.post('/login', async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!username || !password) {
      return res.status(400).render('login', {
        title: 'Masuk Pengurus - Mushola Asy-Syifa',
        usernameInput: username,
        errorMsg: 'Nama pengguna dan kata sandi wajib diisi.'
      });
    }

    const [rows] = await pool.query(
      'SELECT id, nama, username, password, role, aktif FROM users WHERE username = ? LIMIT 1',
      [username]
    );

    if (rows.length === 0) {
      return res.status(401).render('login', {
        title: 'Masuk Pengurus - Mushola Asy-Syifa',
        usernameInput: username,
        errorMsg: 'Nama pengguna atau kata sandi tidak sesuai.'
      });
    }

    const user = rows[0];
    if (!user.aktif) {
      return res.status(403).render('login', {
        title: 'Masuk Pengurus - Mushola Asy-Syifa',
        usernameInput: username,
        errorMsg: 'Akun Anda sedang dinonaktifkan. Hubungi Ketua Takmir.'
      });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).render('login', {
        title: 'Masuk Pengurus - Mushola Asy-Syifa',
        usernameInput: username,
        errorMsg: 'Nama pengguna atau kata sandi tidak sesuai.'
      });
    }

    req.session.user = {
      id: user.id,
      nama: user.nama,
      username: user.username,
      role: user.role
    };

    setFlash(req, 'success', `Selamat datang, ${user.nama}.`);
    return res.redirect(getHomePathForRole(user.role));
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

module.exports = router;
