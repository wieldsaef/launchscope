# METODOLOGI — Token Launch Radar "LaunchScope" (token-radar-01)

Model versi: **launchscope-2**. Semua angka metodologi di dokumen ini
dihitung dari `input/snapshot.json` kit (DefiLlama, as_of 2026-11-14).
Tidak ada nama protokol yang di-hardcode di mana pun: saringan, kalibrasi,
turnamen, dan peringkat semuanya fungsi dari 10 field snapshot.

> **Asal angka.** Semua angka hasil build di dokumen ini adalah keluaran
> build yang sesungguhnya (dicetak program di stdout saat `node main.ts`
> jalan) dan diisi ke dokumen ini dari keluaran itu — bukan diketik dari
> ingatan.

## 1. Corong penyaringan (758 → board)

Tidak berubah dari launchscope-1. Definisi "belum bertoken" dan "bukan
produk turunan" mengikuti definisi watchlist yang diterbitkan penyelenggara
di `input/README.md`, diterapkan ke SELURUH universe — watchlist adalah
lantai, bukan langit-langit.

| Tahap | Aturan (hanya dari field snapshot) | Sisa |
|---|---|---|
| 0. Universe | semua protokol di snapshot | 758 |
| 1. Sudah bertoken disisihkan | `gecko_id`, `symbol`, DAN `mcap_usd` semuanya null untuk lolos | 342 |
| 2. Kategori turunan keluar | kategori ∉ {Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX} | −128 |
| 3. Nama turunan keluar | tanpa kata utuh wrapped/staked/staking, tanpa akhiran penanda versi, tanpa awalan nama bursa | −16 |
| 4. Board | semua yang lolos tahap 1–3, termasuk ke-40 slug watchlist (cakupan 100% terverifikasi saat build) | **198** |

Seluruh 758 baris beserta nasibnya dicatat di Coverage Ledger dashboard —
setiap angka corong di atas bisa diperiksa baris demi baris. Kategori
turunan yang LOLOS saringan memang disengaja: `Restaking`, `Staking Pool`,
`Cross Chain Bridge` tidak ada di daftar eksklusi penyelenggara, jadi tidak
kami keluarkan atas inisiatif sendiri.

## 2. Turnamen model: pemenang dipilih data, bukan selera

Perubahan mendasar dari launchscope-1: tidak ada lagi satu rumus yang
ditetapkan penulis. Enam model kandidat dinilai dengan **leave-one-out
(LOO) yang jujur** atas 128 rekan bertoken bermcap positif: tiap rekan
disembunyikan bergantian, SEMUA parameter model dihitung ulang tanpa rekan
itu, lalu mcap-nya ditebak dari TVL dan catatannya sendiri. Metriknya:
error faktor median (kelipatan meleset), error persentil-90, bias median,
persentase tebakan dalam 2×/3×/10×, dan korelasi peringkat Spearman.

| ID | Model | Isi |
|---|---|---|
| M0 | Flat starter | TVL × 0,25 untuk semua — baseline naif bawaan starter |
| M1 | Global median only | TVL × median global terfit × diskon 0,80; tanpa informasi kategori |
| M2 | launchscope-1 | Shrinkage satu tingkat (kategori → global, K=8) × faktor growth/age/breadth × 0,80 |
| M3 | Two-level shrinkage | Kategori → keluarga → global (K=8 di kedua tingkat) × faktor yang sama |
| M4 | Size curve | Regresi log-log robust (Huber IRLS): log mcap = α + β·log TVL; β dipelajari, bukan diasumsikan 1 |
| M5 | Size curve + hierarchy | Kurva M4 × penyesuaian kategori dari median residual rekan sekategori di sekitar kurva, di-shrink dua tingkat ke 1 |

Keluarga kategori (untuk M3/M5) ditentukan kata kunci nama kategori,
urutan pertama yang cocok menang: Lending & Credit · Curator & Allocator ·
DEX & Liquidity · Derivatives & Basis · Stablecoin & Payments · Bridge ·
Staking & Restaking · Yield & Farming · RWA · Chain & Infra · Other.

**Pemenang turnamen: M4 — Size curve** (error faktor median
LOO 3,51×, p90 30,36×, bias
0,98×, 78,1% tebakan dalam 10×; slope kurva
ukuran terfit β = 0,552). Pemilihan: error median terkecil; seri diputus
p90, lalu bias terdekat ke 1, lalu urutan tetap spesifikasi.

Sesudah pemenang terpilih, **uji ablasi** membuang komponennya satu per
satu (growth, age, breadth untuk M2/M3; penyesuaian hierarkis untuk M5):
komponen yang penghapusannya tidak menaikkan error median **dibuang dari
model produksi**. Komponen terbuang pada build ini: tidak ada — ablasi mematikan tiap faktor bergantian dan tidak satu pun pencabutan memperbaiki error median buta.

Faktor per protokol yang tersisa dihitung persis seperti launchscope-1:
growth = clamp(1 + 0,008 × clamp(change_7d, −40, +60), 0,60, 1,50);
age = 0,75 + 0,45 × min(umur, 1460)/1460 (tak diketahui = 365 hari);
breadth = 1 + 0,02 × min(chain−1, 10). Diskon peluncuran 0,80 hanya
diterapkan model yang memang memakainya (M1/M2/M3) dan dinyatakan sebagai
asumsi skenario, bukan bagian yang disembunyikan.

Agar halaman bisa memeriksa aritmetika board, setiap baris menerbitkan
**kelipatan efektif**: implied = TVL × kelipatan efektif × growth × age ×
breadth × diskon, untuk model pemenang apa pun (untuk model kurva,
kelipatan efektif adalah nilai dasar kurva per dolar TVL).

## 3. Rentang nilai empiris ("empirical valuation range")

Satu angka implied tanpa rentang adalah klaim yang tidak jujur — LOO
membuktikannya (error p90 pemenang puluhan kali lipat). Karena itu setiap
baris board membawa rentang yang lebarnya **dikalibrasi dari error LOO
model produksi sendiri**, dikelompokkan menurut tingkat bukti kategori
baris itu:

| Tingkat bukti | Rekan sekategori | Faktor rentang |
|---|---|---|
| strong | ≥ 8 | dari build |
| thin | 3–7 | dari build |
| sparse ("one-two points") | 1–2 | dari build |
| global | 0 | dari build |

Faktor per tingkat pada build ini: kuat 3,91×, tipis 3,23×, satu-dua titik 3,48×, cadangan global 6,46×. Rentang baris =
implied ÷ faktor sampai implied × faktor. Kelompok tingkat dengan kurang
dari 3 target LOO memakai faktor keseluruhan. Rentang ini adalah rentang
empiris dari mcap rekan **saat ini**, bukan jaminan harga peluncuran.

## 4. Stabilitas peringkat (bootstrap)

Himpunan rekan di-resample dengan penggantian sebanyak 200 kali (PRNG
mulberry32, seed tetap 20261208 — build byte-identik), model produksi
di-fit ulang pada setiap sampel, dan board diperingkat ulang. Setiap baris
menerbitkan: frekuensi masuk 10 besar (%) dan rentang peringkat yang
disapunya. Peringkat yang hanya hidup pada satu sampel rekan terlihat
rapuh; yang kokoh terlihat kokoh. Ini bukan probabilitas token terbit.

## 5. Farm plan dan ekonomi farming (break-even)

Setiap baris membawa 6 langkah konkret dari playbook kelompok kategorinya
(±16 kelompok), seperti launchscope-1: dompet khusus, aksi inti senilai
modal bertingkat dari TVL ($50/$100/$150/$250), aksi kualifikasi mingguan,
jendela tahan dari umur (30/45/60 hari), cek halaman resmi sebelum klaim
(anti-phishing), dan log farm.

Di atasnya, **ekonomi farming** dihitung dari asumsi skenario yang
dinyatakan terbuka — bukan data per protokol dan bukan probabilitas
airdrop:

- gas setup $4–$8 (dari tingkat modal) + gas aksi mingguan $2 × jumlah minggu;
- waktu: setup 15 menit + 10 menit/minggu + 15 menit penutup, dihargai $10/jam;
- opportunity cost modal: 5% per tahun × jendela tahan/365.

Total biaya itu adalah **ambang break-even**: reward peluncuran di bawahnya
membuat farm rugi menurut asumsi ini. Langkah ke-4 farm plan menyebut
angkanya; detail dashboard memerinci komponennya dan pangsa break-even
terhadap implied value baris itu. Tidak ada probabilitas peluncuran token
di mana pun dalam model ini — nilai implied adalah nilai **bila**
diluncurkan, sesuai pembedaan di RULES.txt.

## 6. Yang ditampilkan dashboard (agar juri bisa memverifikasi dari halaman)

- Corong penyaringan berangka + Coverage Ledger 758 baris yang bisa dicari.
- Intelligence Board: peringkat, kelipatan efektif, nilai titik + pita
  rentang empiris, lencana tingkat bukti, stabilitas peringkat.
- Opportunity Frontier: sebaran nilai × stabilitas dengan kuadran
  berlabel (peluang kokoh vs raksasa spekulatif).
- Panel metodologi: blurb pemenang, tabel keluarga dan kategori, konstanta.
- Validation & Sensitivity: tabel turnamen enam model, hasil ablasi,
  faktor rentang per tingkat bukti, sensitivitas board (K shrinkage /
  slope ±0,05 / diskon, sesuai mesin pemenang), dan sebar LOO aktual vs
  tebakan beserta paragraf batas kejujuran.
- Detail per protokol (Evidence Dossier): rincian faktor, konteks rekan,
  rentang + asal lebarnya, stabilitas, ekonomi farming, farm plan; halaman
  menghitung ulang implied baris itu dan mencocokkannya ke board.json.
- Tabel "already trading — set aside": 24 token beredar terbesar sebagai
  bukti pemisahan dan asal-usul bukti rekan.

## 7. Batas kejujuran

- Validasi LOO menguji mcap rekan **saat ini**, bukan mcap hari
  peluncurannya; populasi bertoken belum tentu sama dengan populasi
  pra-token. Rentang disebut rentang empiris, bukan jaminan cakupan.
- Model tidak mengklaim mengalahkan baseline datar pada akurasi titik
  kecuali bila tabel turnamen build ini membuktikannya — angka turnamen
  adalah angkanya, apa pun hasilnya.
- change_7d adalah jendela 7 hari; model menjepitnya keras.
- Implied value adalah klaim model ini, bukan prediksi harga dan bukan
  janji token akan terbit — sesuai penafian di RULES.txt.
