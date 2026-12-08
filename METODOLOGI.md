# METODOLOGI — Token Launch Radar "LaunchScope" (token-radar-01)

Model versi: **launchscope-1**. Semua angka di dokumen ini dihitung dari
`input/snapshot.json` kit (DefiLlama, as_of 2026-11-14) pada 8 Des 2026.
Tidak ada nama protokol yang di-hardcode di mana pun: saringan, kelipatan,
dan peringkat semuanya fungsi dari 10 field snapshot.

## 1. Corong penyaringan (758 → board)

Definisi "belum bertoken" dan "bukan produk turunan" mengikuti definisi
watchlist yang diterbitkan penyelenggara di `input/README.md`, diterapkan ke
SELURUH universe (bukan hanya di atas floor $50 jt) — watchlist adalah lantai,
bukan langit-langit.

| Tahap | Aturan (hanya dari field snapshot) | Sisa |
|---|---|---|
| 0. Universe | semua protokol di snapshot | 758 |
| 1. Sudah bertoken disisihkan | `gecko_id`, `symbol`, DAN `mcap_usd` semuanya null untuk lolos (di snapshot ini mcap non-null selalu berpasangan gecko non-null: 0 pengecualian) | 342 |
| 2. Kategori turunan keluar | kategori ∉ {Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX} — produk wrapped/staked/bridged dari token yang sudah beredar bukan peluncuran baru | −128 |
| 3. Nama turunan keluar | nama tanpa kata utuh wrapped/staked/staking, tanpa akhiran penanda versi (` V2`, ` 2.0`, …), tanpa awalan nama bursa (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex, Gemini) | −16 |
| 4. Board | semua yang lolos tahap 1–3, termasuk ke-40 slug watchlist (cakupan 100% terverifikasi saat build) | **198** |

Kategori turunan yang LOLOS saringan memang disengaja: `Restaking`,
`Staking Pool`, `Cross Chain Bridge` tidak ada di daftar eksklusi
penyelenggara, jadi tidak kami keluarkan atas inisiatif sendiri — aturannya
harus bisa ditunjuk ke definisi tertulis, bukan selera.

## 2. Nilai peluncuran tersirat (implied launch value)

### 2.1 Jangkar: kelipatan rekan sekategori (peer multiples)

Himpunan rekan = protokol yang tokennya sudah beredar dan terukur:
`mcap_usd > 0` dan `tvl_usd > 0` → **128 protokol**. (16 protokol lain
mencatat mcap 0 atau −1 di snapshot — itu bukan harga yang dibayar pasar,
jadi bukan rekan.) Untuk tiap rekan,
rasio `r = mcap_usd / tvl_usd` (berapa dolar kapitalisasi pasar yang dibayar
pasar untuk $1 TVL protokol itu).

Fakta snapshot: r sangat menyebar (p25 0,048, median global **0,223**, p75
1,044, maks ratusan) — jadi yang dipakai MEDIAN, bukan rata-rata, dan kelipatan
kategori dihaluskan (shrinkage) ke median global:

```
mult(c) = (n_c × median_c + K × median_global) / (n_c + K),  K = 8
mult(c) = median_global                       bila kategori null / n_c = 0
mult    = clamp(mult, 0,02 … 3,00)
```

Contoh nyata dari snapshot (dihitung model saat build): Liquid Staking
median 0,041 (n=9) → (9×0,041 + 8×0,223)/17 ≈ 0,126. Canonical Bridge
median 1,126 (n=8) → (8×1,126 + 8×0,223)/16 ≈ 0,674 — sampel kecil tidak
dipercaya penuh, ditarik ke arah median global.
Rentang nilai per baris memakai p25/p75 kategori yang dihaluskan dengan
cara yang sama: `range = tvl × mult25/75 × faktor-faktor yang sama`.

Kenapa bukan kelipatan datar (model starter memakai TVL × 0,25 untuk semua)?
Karena snapshot sendiri membuktikan pasar membayar TVL secara sangat berbeda
per kategori: median Liquid Staking 0,034 vs RWA 0,275 vs Dexs 0,342.
Kelipatan datar menghapus informasi itu; jangkar rekan sekategori memakainya.

### 2.2 Penyesuaian per protokol (semua dari field snapshot)

```
implied = round( tvl_usd × mult(kategori) × growth × age × breadth × 0,80 )
```

- **growth** — momentum TVL 7 hari: `g = clamp(change_7d, −40, +60)`,
  `growth = clamp(1 + 0,008 × g, 0,60, 1,50)`. change_7d null → 1,00 dan
  ditandai "no 7d data" di detail. Rentang penjepit lebih sempit dari starter
  (−60…120) karena perubahan 7 hari adalah sinyal paling bising di snapshot.
- **age** — rekam jejak tanpa token (rubrik juri menyebut persis ini):
  `age = 0,75 + 0,45 × min(age_days, 1460)/1460` → 0,75…1,20. Protokol yang
  bertahun-tahun berjalan tanpa token dan tetap memegang TVL besar adalah
  kandidat peluncuran paling kredibel. listed_at null → umur diperlakukan
  365 hari (faktor ±0,86) dan ditandai "listing date unreported".
- **breadth** — lebar distribusi: `breadth = 1 + 0,02 × min(len(chains)−1, 10)`
  → 1,00…1,20. Protokol yang TVL-nya tersebar di banyak chain punya
  permukaan pengguna nyata yang lebih luas daripada TVL yang sama di 1 chain.
- **0,80** — diskon peluncuran, dinyatakan terbuka: token yang baru terbit
  tidak punya premi likuiditas token rekan yang sudah beredar dan membawa
  overhang unlock; nilai tersirat adalah nilai hari-peluncuran, bukan nilai
  matang. Diterapkan seragam ke semua baris.

Hasil tipikal: protokol median ≈ TVL × 0,223 × ±1,0 × ±1,0 × 1,0 × 0,80
≈ 0,178 × TVL — satu orde dengan starter (0,25 × 0,6–1,0), tetapi setiap
baris bisa ditelusur ke kelipatan kategorinya sendiri.

### 2.3 Peringkat

Urutkan implied menurun; seri → TVL lebih besar dulu; seri lagi → slug
naik (deterministik penuh, dua run byte-identik). Rank 1..N tanpa celah,
implied tidak pernah naik mengikuti rank (syarat gate `sorted_by_value`).

## 3. Farm plan per protokol

Setiap baris membawa 6 langkah konkret (syarat gate: 3–12 string ×
20–600 karakter; tiap langkah memuat aksi + biaya + waktu). Langkah disusun
dari playbook per kelompok kategori (±16 kelompok: Lending/CDP, Dexs/
Liquidity, Yield/Aggregator/Farm, Bridge lintas-chain, RWA, Derivatives/
Perps, Launchpad, Restaking/Staking Pool, Basis Trading, Allocator/Curator,
Payments/Stablecoin, Prediction, Insurance, NFT/Other, Chain, fallback umum).

Variabel per protokol yang mengisi template — semua dari snapshot:
- chain pertama sebagai tempat aksi utama;
- modal bertingkat dari TVL protokol (≥$5 M → $50; ≥$100 jt → $100;
  ≥$1 M → $150; ≥$5 M(iliar) → $250);
- jendela tahan dari umur (muda <180 hari → 60 hari; <365 → 45; selainnya 30;
  umur tak diketahui → 30);
- ritme aksi mingguan sesuai kategori (pasok/pinjam, swap/LP, klaim poin).

Struktur 6 langkah selalu sama supaya bisa dibandingkan antar protokol:
(1) dompet khusus + keamanan, (2) aksi inti senilai modal di chain utama,
(3) aksi kualifikasi mingguan, (4) tahan posisi selama jendela,
(5) cek halaman poin/resmi sebelum klaim apa pun (anti-phishing: tidak
pernah membayar untuk klaim), (6) catat log farm untuk pengulangan/pembongkaran.

## 4. Yang ditampilkan dashboard (agar juri bisa memverifikasi dari halaman)

- Corong penyaringan dengan angka per tahap (dihitung model, bukan diketik).
- Panel metodologi: rumus dalam kata-kata, tabel kelipatan per kategori
  (n rekan, median mentah, kelipatan terhaluskan), dan semua konstanta.
- Board terurut + bisa diurutkan ulang per kolom, filter kategori, filter
  tingkat (Watchlist ≥ $50 jt / Early < $50 jt), pencarian nama.
- Detail per protokol: rincian faktor satu per satu (kelipatan, growth,
  age, breadth, diskon) yang mengalikan TVL menjadi implied, rentang
  p25–p75, konteks rekan kategorinya, dan farm plan bernomor.
- Tabel "already trading — set aside": 24 token beredar terbesar menurut
  mcap beserta rasio mcap/TVL pasarnya sendiri, sebagai bukti pemisahan
  bertoken vs belum (kriteria juri #2) dan sebagai asal-usul kelipatan.
- Halaman menghitung ulang implied tiap baris dari field baris + konstanta
  yang sama dan menandai kecocokannya dengan board.json (pola kejujuran
  yang sama seperti starter, aritmetika kami sendiri).

## 5. Batas kejujuran

- Rasio rekan hanya dari 128 protokol bermcap positif — kategori tanpa rekan
  terukur memakai median global dan itu dinyatakan di dashboard.
- change_7d adalah jendela 7 hari; model menjepitnya keras dan tidak
  membiarkannya mendominasi (±50% maks).
- Implied value adalah klaim model ini, bukan prediksi harga dan bukan
  janji token akan terbit — sesuai penafian di RULES.txt.
