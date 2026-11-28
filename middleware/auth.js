const { formatRupiah, formatTanggalID, formatBulanTahun } = require('../db/pool');

const APPROVAL_THRESHOLD = 100000;

const ROLE_LABELS = {
  ketua: 'Ketua Takmir',
  bendahara: 'Bendahara',
  marbot: 'Marbot / Operasional'
};

function getHomePathForRole(role) {
  return role === 'marbot' ? '/inventaris' : '/dashboard';
}

function setFlash(req, type, text) {
  req.session.flash = { type, text };
}

function attachLocals(req, res, next) {
  res.locals.user = req.session.user || null;
  res.locals.currentPath = req.path;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;

  res.locals.formatRupiah = formatRupiah;
  res.locals.formatTanggalID = formatTanggalID;
  res.locals.formatBulanTahun = formatBulanTahun;
  res.locals.roleLabels = ROLE_LABELS;
  res.locals.approvalThreshold = APPROVAL_THRESHOLD;
  next();
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    setFlash(req, 'error', 'Silakan masuk terlebih dahulu untuk mengakses halaman pengurus.');
    return res.redirect('/login');
  }
  return next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.redirect('/login');
    }
    if (!allowedRoles.includes(req.session.user.role)) {
      return res.status(403).render('error', {
        title: 'Akses Dibatasi',
        code: 403,
        message: 'Peran akun Anda tidak memiliki izin untuk membuka halaman atau melakukan aksi ini.',
        backUrl: getHomePathForRole(req.session.user.role)
      });
    }
    return next();
  };
}

module.exports = {
  APPROVAL_THRESHOLD,
  ROLE_LABELS,
  getHomePathForRole,
  setFlash,
  attachLocals,
  requireAuth,
  requireRole
};
