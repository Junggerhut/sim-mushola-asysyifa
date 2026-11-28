const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { createApp } = require('../server');
const { pool } = require('../db/pool');
const { runSeed } = require('../db/seed');

function collectFiles(dir, ext) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full, ext));
    else if (full.endsWith(ext)) results.push(full);
  }
  return results;
}

class Client {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }

  async req(urlPath, { method = 'GET', body = null } = {}) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    if (body && typeof body === 'string') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers,
      body,
      redirect: 'manual'
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), text };
  }
}

async function runTests() {
  // 1. Static checks: no em dash or decorative emoji in views
  const ejsFiles = collectFiles(path.join(__dirname, '..', 'views'), '.ejs');
  for (const file of ejsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert(!content.includes('\u2014'), `Found em dash in ${file}`);
    assert(!/[\u{1F300}-\u{1FAFF}]/u.test(content), `Found decorative emoji in ${file}`);
  }
  console.log(`[PASS] Static template check across ${ejsFiles.length} EJS files (no em dash, no emoji).`);

  // 2. Fresh seed
  await runSeed();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 3. Public report
    const anon = new Client(baseUrl);
    const pub = await anon.req('/');
    assert.strictEqual(pub.status, 200);
    assert(pub.text.includes('Rp 4.275.000'), 'Public page should show Saldo Akhir Rp 4.275.000');
    assert(pub.text.includes('Rp 2.150.000'), 'Public page should show Nov masuk Rp 2.150.000');
    assert(pub.text.includes('Rp 1.125.000'), 'Public page should show Nov keluar Rp 1.125.000');
    assert(pub.text.includes('Karpet shaf'), 'Public page should show asset list');

    // Unauthenticated guard
    const unauth = await anon.req('/dashboard');
    assert.strictEqual(unauth.status, 302);
    assert.strictEqual(unauth.location, '/login');
    console.log('[PASS] Public transparency report & auth redirect verified.');

    // 4. Role RBAC: Marbot
    const marbot = new Client(baseUrl);
    const mLogin = await marbot.req('/login', {
      method: 'POST',
      body: 'username=marbot&password=marbot123'
    });
    assert.strictEqual(mLogin.status, 302);
    assert.strictEqual(mLogin.location, '/inventaris');

    const mUsers = await marbot.req('/users');
    assert.strictEqual(mUsers.status, 403);
    const mInv = await marbot.req('/inventaris');
    assert.strictEqual(mInv.status, 200);
    console.log('[PASS] Marbot RBAC verified.');

    // 5. Bendahara flow & business rules
    const bend = new Client(baseUrl);
    const bLogin = await bend.req('/login', {
      method: 'POST',
      body: 'username=bendahara&password=bendahara123'
    });
    assert.strictEqual(bLogin.status, 302);
    assert.strictEqual(bLogin.location, '/dashboard');

    for (const p of [
      '/dashboard',
      '/transaksi',
      '/transaksi/masuk',
      '/transaksi/keluar',
      '/pengajuan',
      '/inventaris',
      '/peminjaman',
      '/peminjaman/baru',
      '/laporan?tab=kas',
      '/laporan?tab=aset',
      '/laporan?tab=peminjaman'
    ]) {
      const r = await bend.req(p);
      assert.strictEqual(r.status, 200, `Expected 200 for ${p}, got ${r.status}`);
    }

    // Rule: > Rp 100.000 without pengajuan must be blocked
    await bend.req('/transaksi/keluar', {
      method: 'POST',
      body: 'tanggal=2026-11-28&kategori_id=3&jumlah=150000&keterangan=Tes+tanpa+izin'
    });
    const [txBlocked] = await pool.query("SELECT id FROM transaksi_kas WHERE keterangan = 'Tes tanpa izin'");
    assert.strictEqual(txBlocked.length, 0, 'Expense > 100.000 without approval must be rejected');

    // Rule: Expense > balance must be blocked
    await bend.req('/transaksi/keluar', {
      method: 'POST',
      body: 'tanggal=2026-11-28&kategori_id=3&pengajuan_id=6&jumlah=99000000&keterangan=Tes+saldo+kurang'
    });
    const [txOver] = await pool.query("SELECT id FROM transaksi_kas WHERE keterangan = 'Tes saldo kurang'");
    assert.strictEqual(txOver.length, 0, 'Expense exceeding balance must be rejected');

    // Rule: Realize approved pengajuan #6 with auto-created asset
    await bend.req('/transaksi/keluar', {
      method: 'POST',
      body: 'tanggal=2026-11-28&kategori_id=6&pengajuan_id=6&jumlah=450000&keterangan=Beli+2+mikrofon+nirkabel&is_pembelian_aset=1&nama_barang=Mikrofon+nirkabel&jumlah_aset=2&tahun_perolehan=2026&lokasi=Ruang+utama'
    });
    const [txCreated] = await pool.query("SELECT id, kode_transaksi FROM transaksi_kas WHERE keterangan = 'Beli 2 mikrofon nirkabel'");
    assert.strictEqual(txCreated.length, 1, 'Approved expense should be recorded');
    const [invCreated] = await pool.query('SELECT kode_barang, sumber FROM inventaris WHERE transaksi_id = ?', [txCreated[0].id]);
    assert.strictEqual(invCreated.length, 1, 'Asset should auto-link to transaksi_id');
    assert.strictEqual(invCreated[0].sumber, 'beli');
    console.log(`[PASS] Kas Keluar business rules & auto-inventaris verified (${txCreated[0].kode_transaksi} -> ${invCreated[0].kode_barang}).`);

    // Rule: Peminjaman stock check + return damaged updates inventaris.kondisi
    await marbot.req('/peminjaman', {
      method: 'POST',
      body: 'inventaris_id=1&peminjam=Tes+Over&kontak=0811&jumlah=99&tgl_pinjam=2026-11-28&tgl_kembali_rencana=2026-11-29'
    });
    const [loanOver] = await pool.query("SELECT id FROM peminjaman WHERE peminjam = 'Tes Over'");
    assert.strictEqual(loanOver.length, 0, 'Loan exceeding available stock must be rejected');

    await marbot.req('/peminjaman', {
      method: 'POST',
      body: 'inventaris_id=9&peminjam=Warga+Uji&kontak=0811&jumlah=1&tgl_pinjam=2026-11-28&tgl_kembali_rencana=2026-11-29'
    });
    const [loanOk] = await pool.query("SELECT id FROM peminjaman WHERE peminjam = 'Warga Uji'");
    assert.strictEqual(loanOk.length, 1);

    await marbot.req(`/peminjaman/${loanOk[0].id}/kembali`, {
      method: 'POST',
      body: 'tgl_kembali=2026-11-28&kondisi_kembali=rusak+ringan&catatan=Kaca+retak'
    });
    const [invDamaged] = await pool.query('SELECT kondisi FROM inventaris WHERE id = 9');
    assert.strictEqual(invDamaged[0].kondisi, 'rusak ringan', 'Damaged return must update inventaris.kondisi');
    console.log('[PASS] Loan stock validation & damaged return propagation verified.');

    // 6. Ketua flow: user management & approval
    const ketua = new Client(baseUrl);
    await ketua.req('/login', {
      method: 'POST',
      body: 'username=ketua&password=ketua123'
    });
    const kUsers = await ketua.req('/users');
    assert.strictEqual(kUsers.status, 200);
    const kUsersNew = await ketua.req('/users/baru');
    assert.strictEqual(kUsersNew.status, 200);

    await ketua.req('/pengajuan/7/keputusan', {
      method: 'POST',
      body: 'keputusan=disetujui'
    });
    const [pgApproved] = await pool.query('SELECT status FROM pengajuan WHERE id = 7');
    assert.strictEqual(pgApproved[0].status, 'disetujui');
    console.log('[PASS] Ketua Takmir approval & user management verified.');
  } finally {
    server.close();
    // Restore clean seeded state for user demo
    await runSeed();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
