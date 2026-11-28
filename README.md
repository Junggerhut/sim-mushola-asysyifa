# Sistem Informasi Manajemen Kas & Inventaris - Mushola Asy-Syifa

Prototipe aplikasi web berbasis **ERP Sederhana** untuk mengelola keuangan kas (infak, donasi, dan pengeluaran operasional) serta inventaris aset (pembelian, wakaf, peminjaman, dan perawatan) pada **Mushola Asy-Syifa**, Perumahan Sendangmulyo, Jl. Bukit Kemuning 8, Kota Semarang.

Proyek ini disusun untuk Tugas Final Proyek Mata Kuliah **Sistem Informasi Manajemen** (Program Studi Teknik Informatika, FMIPA, Universitas Negeri Semarang, Tahun 2026).

## Anggota Kelompok
| Nama | NIM |
| --- | --- |
| Ahmad Dzaki Fadlurrahman | 2404130051 |
| Muhammad Syarif Sabiqul Khoir | 2404130053 |
| Fariz Akhadi | 2404130060 |
| Muhammad Rafa Fathurrahim | 2404130098 |

## Fitur Utama & Aturan Bisnis
- **Halaman Laporan Publik (`/`)**: Dapat diakses jamaah tanpa login; menampilkan saldo kas terkini, grafik arus kas 6 bulan terakhir, ringkasan per kategori, rincian pengeluaran, dan status kondisi aset tanpa menampilkan data pribadi donatur.
- **Dasbor Pengurus (`/dashboard`)**: Ringkasan saldo kas, arus kas bulanan, daftar pengajuan menunggu keputusan, peminjaman aktif, mutasi terakhir, serta daftar aset yang perlu perawatan.
- **Buku Kas & Transaksi (`/transaksi`)**: Pencatatan kas masuk (`KM-YYMM-nnn`) dan kas keluar (`KK-YYMM-nnn`), unggah bukti nota (`JPG`/`PNG`/`WEBP`), validasi kecukupan saldo, kewajiban pengajuan berstatus *Disetujui* untuk pengeluaran di atas **Rp 100.000**, integrasi pembelian aset otomatis ke tabel `inventaris`, serta *audit trail*.
- **Pengajuan & Persetujuan Biaya (`/pengajuan`)**: Pengajuan kebutuhan oleh marbot/pengurus dan persetujuan/penolakan oleh Ketua Takmir.
- **Inventaris & Perawatan Aset (`/inventaris`)**: Pendataan barang (`INV-nnn`) dari pembelian kas maupun wakaf, pencarian/filter kondisi, serta riwayat perawatan.
- **Peminjaman & Pengembalian (`/peminjaman`)**: Validasi stok tersedia saat peminjaman dan pembaruan otomatis status aset ke *Rusak ringan* / *Rusak berat* bila barang dikembalikan dalam kondisi bermasalah.
- **Laporan Siap Cetak / PDF (`/laporan`)**: Laporan Kas Bulanan, Rekapitulasi Aset Inventaris, dan Laporan Peminjaman Aset berformat cetak A4 lengkap dengan kop mushola dan kolom tanda tangan.
- **Kelola Pengguna (`/users`)**: Manajemen akun pengurus (`ketua`, `bendahara`, `marbot`) dan reset kata sandi khusus Ketua Takmir.

## Arsitektur & Struktur Folder
- `server.js` — Titik masuk Express, konfigurasi *session*, `helmet`, dan *routing*
- `db/` — Skema MySQL (`schema.sql`), *connection pool* & helper (`pool.js`, `queries.js`), dan data awal realistis (`seed.js`)
- `middleware/` — Autentikasi dan pembatasan hak akses berbasis peran (`auth.js`)
- `routes/` — Pengendali rute publik, dasbor, transaksi kas, pengajuan, inventaris, peminjaman, laporan, dan pengguna
- `views/` — Template EJS *server-side rendering*
- `public/` — Stylesheet (`css/app.css`), skrip klien (`js/app.js`), dan folder unggahan nota (`uploads/`)
- `tests/verify.js` — Pengujian otomatis rute, RBAC, dan aturan bisnis

## Cara Menjalankan di Komputer Lokal (XAMPP + Node.js)
1. Buka **XAMPP Control Panel**, lalu jalankan layanan **MySQL** (`Start`).
2. Clone repositori dan masuk ke direktori proyek:
   ```powershell
   git clone https://github.com/Junggerhut/sim-mushola-asysyifa.git
   cd sim-mushola-asysyifa
   ```
3. Install dependensi Node.js:
   ```powershell
   npm.cmd install
   ```
4. Buat database `sim_mushola_asysyifa` dan isi data contoh realistis (November 2026):
   ```powershell
   node db/seed.js
   ```
5. Jalankan server aplikasi:
   ```powershell
   node server.js
   ```
6. Buka browser ke `http://localhost:3000`.

### Menjalankan Uji Otomatis
```powershell
node tests/verify.js
```

## Akun Uji Coba
| Peran | Username | Kata Sandi | Hak Akses Utama |
| --- | --- | --- | --- |
| Ketua Takmir | `ketua` | `ketua123` | Dasbor, persetujuan pengeluaran (> Rp 100.000), laporan, kelola pengguna |
| Bendahara | `bendahara` | `bendahara123` | Dasbor, catat kas masuk/keluar, unggah nota, inventaris, laporan |
| Marbot / Operasional | `marbot` | `marbot123` | Pengajuan kebutuhan, inventaris aset, peminjaman & pengembalian, perawatan |
| Jamaah (Publik) | *Tanpa login* | - | Halaman utama `/` (Laporan Publik transparan tanpa data pribadi donatur) |
