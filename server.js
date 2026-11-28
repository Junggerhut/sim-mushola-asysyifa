const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const { attachLocals } = require('./middleware/auth');
const { ensureSeeded } = require('./db/seed');

const publicRoutes = require('./routes/public');
const dashboardRoutes = require('./routes/dashboard');
const transaksiRoutes = require('./routes/transaksi');
const pengajuanRoutes = require('./routes/pengajuan');
const inventarisRoutes = require('./routes/inventaris');
const peminjamanRoutes = require('./routes/peminjaman');
const laporanRoutes = require('./routes/laporan');
const usersRoutes = require('./routes/users');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          formAction: ["'self'"]
        }
      }
    })
  );

  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.use(
    session({
      name: 'sim_asysyifa_sid',
      secret: process.env.SESSION_SECRET || 'mushola-asysyifa-sendangmulyo-2026',
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 8 * 60 * 60 * 1000
      }
    })
  );

  app.use(attachLocals);

  app.use(publicRoutes);
  app.use(dashboardRoutes);
  app.use(transaksiRoutes);
  app.use(pengajuanRoutes);
  app.use(inventarisRoutes);
  app.use(peminjamanRoutes);
  app.use(laporanRoutes);
  app.use(usersRoutes);

  app.use((req, res) => {
    res.status(404).render('error', {
      title: 'Halaman Tidak Ditemukan',
      code: 404,
      message: 'Alamat halaman yang Anda buka tidak tersedia di sistem.',
      backUrl: req.session.user ? '/dashboard' : '/'
    });
  });

  app.use((err, req, res, _next) => {
    console.error('Server error:', err);
    res.status(500).render('error', {
      title: 'Terjadi Gangguan Sistem',
      code: 500,
      message: 'Terjadi kesalahan saat memproses permintaan. Pastikan layanan MySQL XAMPP berjalan.',
      backUrl: req.session.user ? '/dashboard' : '/'
    });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  ensureSeeded()
    .then(() => {
      const app = createApp();
      app.listen(port, '0.0.0.0', () => {
        console.log(`SIM Mushola Asy-Syifa berjalan di http://localhost:${port}`);
      });
    })
    .catch((err) => {
      console.error('Gagal menyiapkan database saat startup:', err);
      process.exit(1);
    });
}

module.exports = { createApp };
