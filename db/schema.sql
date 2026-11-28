CREATE DATABASE IF NOT EXISTS sim_mushola_asysyifa
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE sim_mushola_asysyifa;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  username VARCHAR(50) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('ketua', 'bendahara', 'marbot') NOT NULL,
  aktif TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS kategori_transaksi (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(80) NOT NULL,
  jenis ENUM('masuk', 'keluar') NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pengajuan (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  tanggal DATE NOT NULL,
  keperluan VARCHAR(200) NOT NULL,
  perkiraan_biaya DECIMAL(12, 0) NOT NULL,
  status ENUM('menunggu', 'disetujui', 'ditolak') NOT NULL DEFAULT 'menunggu',
  disetujui_oleh INT NULL,
  tgl_keputusan DATE NULL,
  CONSTRAINT fk_pengajuan_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_pengajuan_ketua FOREIGN KEY (disetujui_oleh) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transaksi_kas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kode_transaksi VARCHAR(20) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  kategori_id INT NOT NULL,
  pengajuan_id INT NULL,
  jumlah DECIMAL(12, 0) NOT NULL,
  keterangan VARCHAR(255) NOT NULL,
  bukti_nota VARCHAR(255) NULL,
  user_id INT NOT NULL,
  CONSTRAINT fk_transaksi_kategori FOREIGN KEY (kategori_id) REFERENCES kategori_transaksi(id),
  CONSTRAINT fk_transaksi_pengajuan FOREIGN KEY (pengajuan_id) REFERENCES pengajuan(id),
  CONSTRAINT fk_transaksi_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventaris (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kode_barang VARCHAR(20) NOT NULL UNIQUE,
  nama_barang VARCHAR(100) NOT NULL,
  jumlah INT NOT NULL,
  tahun_perolehan YEAR NOT NULL,
  sumber ENUM('beli', 'wakaf') NOT NULL,
  kondisi ENUM('baik', 'rusak ringan', 'rusak berat') NOT NULL DEFAULT 'baik',
  lokasi VARCHAR(80) NOT NULL,
  transaksi_id INT NULL,
  CONSTRAINT fk_inventaris_transaksi FOREIGN KEY (transaksi_id) REFERENCES transaksi_kas(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS peminjaman (
  id INT AUTO_INCREMENT PRIMARY KEY,
  inventaris_id INT NOT NULL,
  user_id INT NOT NULL,
  peminjam VARCHAR(100) NOT NULL,
  kontak VARCHAR(20) NOT NULL,
  jumlah INT NOT NULL,
  tgl_pinjam DATE NOT NULL,
  tgl_kembali_rencana DATE NOT NULL,
  tgl_kembali DATE NULL,
  status ENUM('dipinjam', 'dikembalikan') NOT NULL DEFAULT 'dipinjam',
  kondisi_kembali ENUM('baik', 'rusak ringan', 'rusak berat') NULL,
  catatan VARCHAR(255) NULL,
  CONSTRAINT fk_peminjaman_inventaris FOREIGN KEY (inventaris_id) REFERENCES inventaris(id),
  CONSTRAINT fk_peminjaman_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS perawatan (
  id INT AUTO_INCREMENT PRIMARY KEY,
  inventaris_id INT NOT NULL,
  tanggal DATE NOT NULL,
  keterangan VARCHAR(255) NOT NULL,
  biaya DECIMAL(12, 0) NOT NULL,
  CONSTRAINT fk_perawatan_inventaris FOREIGN KEY (inventaris_id) REFERENCES inventaris(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tabel VARCHAR(40) NOT NULL,
  record_id INT NOT NULL,
  aksi ENUM('tambah', 'ubah', 'hapus', 'setuju', 'tolak') NOT NULL,
  ringkasan VARCHAR(255) NOT NULL,
  user_id INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
