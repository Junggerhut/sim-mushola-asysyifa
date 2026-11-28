const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { DB_CONFIG } = require('./pool');

async function runSeed() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');
  const tableSql = rawSql
    .replace(/CREATE DATABASE IF NOT EXISTS[\s\S]*?;\s*/i, '')
    .replace(/USE\s+`?[\w-]+`?\s*;\s*/i, '');

  const conn = await mysql.createConnection({
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
    multipleStatements: true,
    dateStrings: true
  });

  try {
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${DB_CONFIG.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (_err) {
      // Abaikan jika managed database (seperti Railway) sudah membuat database sebelumnya
    }
    await conn.query(`USE \`${DB_CONFIG.database}\``);
    await conn.query(tableSql);

    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'audit_log',
      'perawatan',
      'peminjaman',
      'inventaris',
      'transaksi_kas',
      'pengajuan',
      'kategori_transaksi',
      'users'
    ]) {
      await conn.query(`TRUNCATE TABLE ${table}`);
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    // 1. Users (3 role takmir)
    const usersData = [
      ['Ahmad Romdhoni', 'ketua', bcrypt.hashSync('ketua123', 10), 'ketua', 1],
      ['Siti Aminah', 'bendahara', bcrypt.hashSync('bendahara123', 10), 'bendahara', 1],
      ['Budi Santoso', 'marbot', bcrypt.hashSync('marbot123', 10), 'marbot', 1]
    ];
    await conn.query(
      'INSERT INTO users (nama, username, password, role, aktif) VALUES ?',
      [usersData]
    );
    const idKetua = 1;
    const idBendahara = 2;
    const idMarbot = 3;

    // 2. Kategori transaksi (final sesuai konfirmasi)
    const kategoriData = [
      ['Infak Kotak Amal', 'masuk'],     // id 1
      ['Donasi', 'masuk'],               // id 2
      ['Listrik & Air', 'keluar'],       // id 3
      ['Kebersihan', 'keluar'],          // id 4
      ['Konsumsi Kajian', 'keluar'],     // id 5
      ['Perlengkapan Ibadah', 'keluar'], // id 6
      ['Perawatan Aset', 'keluar']       // id 7
    ];
    await conn.query('INSERT INTO kategori_transaksi (nama, jenis) VALUES ?', [kategoriData]);

    // 3. Pengajuan pengeluaran (> Rp 100.000 wajib disetujui Ketua)
    // id 1..5: sudah disetujui & direalisasikan pada Nov 2026
    // id 6: disetujui, siap direalisasikan oleh Bendahara saat demo
    // id 7..8: menunggu persetujuan Ketua Takmir saat demo
    const pengajuanData = [
      [idMarbot, '2026-11-04', 'Snack kajian Ahad pagi (60 jamaah)', 150000, 'disetujui', idKetua, '2026-11-04'],
      [idMarbot, '2026-11-10', 'Pembayaran tagihan air PDAM bulan berjalan', 220000, 'disetujui', idKetua, '2026-11-10'],
      [idMarbot, '2026-11-11', 'Pembelian token listrik prabayar mushola', 200000, 'disetujui', idKetua, '2026-11-11'],
      [idMarbot, '2026-11-12', 'Perbaikan kapasitor dan pembersihan kipas angin', 120000, 'disetujui', idKetua, '2026-11-12'],
      [idMarbot, '2026-11-13', 'Pengadaan karpet shaf tambahan 2 gulungan', 350000, 'disetujui', idKetua, '2026-11-13'],
      [idMarbot, '2026-11-15', 'Pengadaan 2 unit mikrofon nirkabel imam', 450000, 'disetujui', idKetua, '2026-11-16'],
      [idMarbot, '2026-11-26', 'Servis rutin 4 kipas angin dinding ruang utama', 240000, 'menunggu', null, null],
      [idMarbot, '2026-11-27', 'Pengadaan 10 sajadah baru untuk shaf depan', 300000, 'menunggu', null, null]
    ];
    await conn.query(
      'INSERT INTO pengajuan (user_id, tanggal, keperluan, perkiraan_biaya, status, disetujui_oleh, tgl_keputusan) VALUES ?',
      [pengajuanData]
    );

    // 4. Riwayat kas Juni-Oktober 2026 agar grafik 6 bulan realistis
    // dan saldo awal per 1 November 2026 tepat = Rp 3.250.000
    const historiTransaksi = [
      ['KM-2606-001', '2026-06-05', 1, null, 750000, 'Infak kotak amal minggu pertama & kedua', null, idBendahara],
      ['KM-2606-002', '2026-06-20', 2, null, 700000, 'Donasi warga blok B', null, idBendahara],
      ['KK-2606-001', '2026-06-12', 3, null, 420000, 'Listrik & air PDAM Juni', null, idBendahara],
      ['KK-2606-002', '2026-06-24', 5, null, 400000, 'Konsumsi pengajian bulanan Juni', null, idBendahara],

      ['KM-2607-001', '2026-07-07', 1, null, 920000, 'Infak kotak amal bulan Juli', null, idBendahara],
      ['KM-2607-002', '2026-07-22', 2, null, 700000, 'Donasi operasional Juli', null, idBendahara],
      ['KK-2607-001', '2026-07-14', 3, null, 440000, 'Listrik & air PDAM Juli', null, idBendahara],
      ['KK-2607-002', '2026-07-25', 4, null, 500000, 'Perlengkapan kebersihan & karbol', null, idBendahara],

      ['KM-2608-001', '2026-08-09', 1, null, 880000, 'Infak kotak amal bulan Agustus', null, idBendahara],
      ['KM-2608-002', '2026-08-21', 2, null, 700000, 'Donasi jamaah PHBI Agustus', null, idBendahara],
      ['KK-2608-001', '2026-08-11', 3, null, 450000, 'Listrik & air PDAM Agustus', null, idBendahara],
      ['KK-2608-002', '2026-08-23', 5, null, 600000, 'Konsumsi pengajian peringatan kemerdekaan', null, idBendahara],

      ['KM-2609-001', '2026-09-06', 1, null, 1040000, 'Infak kotak amal bulan September', null, idBendahara],
      ['KM-2609-002', '2026-09-19', 2, null, 700000, 'Donasi rutin September', null, idBendahara],
      ['KK-2609-001', '2026-09-10', 3, null, 430000, 'Listrik & air PDAM September', null, idBendahara],
      ['KK-2609-002', '2026-09-21', 7, null, 550000, 'Perbaikan instalasi keran tempat wudhu', null, idBendahara],

      ['KM-2610-001', '2026-10-04', 1, null, 1110000, 'Infak kotak amal bulan Oktober', null, idBendahara],
      ['KM-2610-002', '2026-10-18', 2, null, 700000, 'Donasi jamaah Oktober', null, idBendahara],
      ['KK-2610-001', '2026-10-12', 3, null, 460000, 'Listrik & air PDAM Oktober', null, idBendahara],
      ['KK-2610-002', '2026-10-25', 6, null, 700000, 'Pembelian mukena dan perlengkapan tempat wudhu', null, idBendahara]
    ];

    // 5. Exact 11 November 2026 transactions matching Minggu 3 report
    const novTransaksi = [
      ['KM-2611-001', '2026-11-01', 1, null, 410000, 'Infak kotak amal Jumat', null, idBendahara],
      ['KM-2611-002', '2026-11-03', 2, null, 435000, 'Donasi transfer jamaah', null, idBendahara],
      ['KK-2611-001', '2026-11-05', 5, 1, 150000, 'Snack kajian Ahad', null, idBendahara],
      ['KM-2611-003', '2026-11-07', 1, null, 385000, 'Infak kotak amal Jumat', null, idBendahara],
      ['KK-2611-002', '2026-11-08', 4, null, 85000, 'Sabun dan pel', null, idBendahara],
      ['KM-2611-004', '2026-11-10', 2, null, 500000, 'Donasi hamba Allah', null, idBendahara],
      ['KK-2611-003', '2026-11-11', 3, 2, 220000, 'Tagihan air PDAM', null, idBendahara],
      ['KK-2611-004', '2026-11-12', 3, 3, 200000, 'Token listrik mushola', null, idBendahara],
      ['KK-2611-005', '2026-11-13', 7, 4, 120000, 'Perbaikan kipas angin', null, idBendahara],
      ['KK-2611-006', '2026-11-14', 6, 5, 350000, 'Karpet shaf 2 gulungan', null, idBendahara],
      ['KM-2611-005', '2026-11-14', 1, null, 420000, 'Infak kotak amal Jumat', null, idBendahara]
    ];

    await conn.query(
      'INSERT INTO transaksi_kas (kode_transaksi, tanggal, kategori_id, pengajuan_id, jumlah, keterangan, bukti_nota, user_id) VALUES ?',
      [[...historiTransaksi, ...novTransaksi]]
    );

    const [karpetTx] = await conn.query("SELECT id FROM transaksi_kas WHERE kode_transaksi = 'KK-2611-006'");
    const karpetTxId = karpetTx[0].id;

    // 6. Exact 11 inventaris assets (42 total unit: 34 Baik, 6 Rusak Ringan, 2 Rusak Berat)
    const inventarisData = [
      ['INV-001', 'Karpet shaf', 6, 2022, 'beli', 'baik', 'Ruang utama', karpetTxId],
      ['INV-002', 'Pengeras suara portable', 1, 2023, 'wakaf', 'baik', 'Gudang', null],
      ['INV-003', 'Kipas angin dinding', 4, 2021, 'beli', 'rusak ringan', 'Ruang utama', null],
      ['INV-004', 'Mikrofon', 2, 2020, 'beli', 'rusak berat', 'Gudang', null],
      ['INV-005', 'Tikar lipat', 8, 2024, 'wakaf', 'baik', 'Gudang', null],
      ['INV-006', 'Rak mukena', 2, 2022, 'wakaf', 'baik', 'Ruang putri', null],
      ['INV-007', "Al-Qur'an", 14, 2019, 'wakaf', 'baik', 'Rak utama', null],
      ['INV-008', 'Sajadah', 2, 2021, 'beli', 'rusak ringan', 'Ruang putri', null],
      ['INV-009', 'Jam dinding', 1, 2022, 'beli', 'baik', 'Ruang utama', null],
      ['INV-010', 'Dispenser', 1, 2023, 'wakaf', 'baik', 'Serambi', null],
      ['INV-011', 'Rak sepatu', 1, 2020, 'beli', 'baik', 'Teras', null]
    ];
    await conn.query(
      'INSERT INTO inventaris (kode_barang, nama_barang, jumlah, tahun_perolehan, sumber, kondisi, lokasi, transaksi_id) VALUES ?',
      [inventarisData]
    );

    // 7. Exact 4 peminjaman records (nomor telepon disamarkan sesuai etika privasi data)
    const peminjamanData = [
      [2, idMarbot, 'Bpk. Slamet', '0812-xxxx-1001', 1, '2026-11-02', '2026-11-03', '2026-11-03', 'dikembalikan', 'baik', 'Dikembalikan lengkap beserta kabel daya'],
      [5, idMarbot, 'Ibu Ratna', '0813-xxxx-2002', 2, '2026-11-10', '2026-11-15', null, 'dipinjam', null, 'Untuk pengajian RT 03'],
      [3, idMarbot, 'Bpk. Joko', '0857-xxxx-3003', 1, '2026-11-12', '2026-11-14', null, 'dipinjam', null, 'Dipinjam untuk rapat warga'],
      [1, idMarbot, 'Panitia RT', '0819-xxxx-4004', 1, '2026-11-13', '2026-11-16', null, 'dipinjam', null, 'Untuk kegiatan kerja bakti lingkungan']
    ];
    await conn.query(
      'INSERT INTO peminjaman (inventaris_id, user_id, peminjam, kontak, jumlah, tgl_pinjam, tgl_kembali_rencana, tgl_kembali, status, kondisi_kembali, catatan) VALUES ?',
      [peminjamanData]
    );

    // 8. Sample perawatan history
    await conn.query(
      'INSERT INTO perawatan (inventaris_id, tanggal, keterangan, biaya) VALUES (?, ?, ?, ?)',
      [3, '2026-11-13', 'Penggantian kapasitor dan pembersihan motor 1 unit kipas angin', 120000]
    );

    // 9. Sample audit logs
    const auditData = [
      ['transaksi_kas', 21, 'tambah', 'KM-2611-001: Infak kotak amal Jumat (Rp 410.000)', idBendahara],
      ['pengajuan', 5, 'setuju', 'Menyetujui pengajuan: Pengadaan karpet shaf tambahan 2 gulungan', idKetua],
      ['transaksi_kas', 30, 'tambah', 'KK-2611-006: Karpet shaf 2 gulungan (Rp 350.000)', idBendahara],
      ['inventaris', 1, 'tambah', 'INV-001: Karpet shaf tertaut ke transaksi KK-2611-006', idBendahara]
    ];
    await conn.query(
      'INSERT INTO audit_log (tabel, record_id, aksi, ringkasan, user_id) VALUES ?',
      [auditData]
    );

    console.log('Seed selesai: database sim_mushola_asysyifa siap digunakan.');
  } finally {
    await conn.end();
  }
}

async function ensureSeeded() {
  const { pool } = require('./pool');
  try {
    const [rows] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
    if (Number(rows[0].cnt || 0) > 0) return false;
  } catch (_err) {
    // Tabel belum dibuat, lanjutkan seed awal
  }
  await runSeed();
  return true;
}

if (require.main === module) {
  runSeed().catch((err) => {
    console.error('Gagal menjalankan seed:', err);
    process.exit(1);
  });
}

module.exports = { runSeed, ensureSeeded };
