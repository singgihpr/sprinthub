"""Manual test scenarios for every SprintHub feature, as an Excel workbook.

The app serves it from Help (GET /api/orgs/{org_id}/docs/test-scenarios), built from MODULES on
each request. Add or change rows here with every feature or fix (see CLAUDE.md).
To write a file locally:  python backend/test_scenarios.py out.xlsx   (needs openpyxl)
Each scenario: (feature, scenario, role, precondition, steps, test data, expected result, priority, type).
"""
import sys

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

H, M, L = "High", "Medium", "Low"
POS, NEG = "Positif", "Negatif"
OWN, ADM, MGR, MEM, GST, ANY, STAFF = "Owner", "Admin", "Manager", "Member", "Guest", "Semua role", "Owner/Admin/Manager/Member"

MODULES = [
    ("AUTH", "Auth & Workspace", [
        ("Login", "Login dengan Google", ANY, "Akun Google terdaftar", "1. Buka /login\n2. Klik \"Continue with Google\"\n3. Pilih akun", "Akun Google tim", "Halaman Google menampilkan domain SprintHub (bukan emergentagent.com); setelah memilih akun, masuk ke Dashboard workspace terakhir", H, POS),
        ("Login", "Login Google untuk akun email yang sudah ada", ANY, "Akun email terdaftar dengan alamat Gmail/Workspace yang sama", "1. Buka /login\n2. Klik \"Continue with Google\"\n3. Pilih akun dengan email yang sama", "Akun Google dengan email terdaftar", "Masuk ke akun yang sama; workspace dan task tetap ada, tidak ada akun ganda", H, POS),
        ("Login", "Login Google dibatalkan", ANY, "Belum login", "1. Klik \"Continue with Google\"\n2. Klik Cancel di halaman Google", "-", "Kembali ke /login dengan pesan \"Google sign-in failed\"; tidak login", M, NEG),
        ("Login", "Callback Google tanpa sesi login yang sah", ANY, "Belum login", "1. Buka /api/auth/oidc/callback?code=abc&state=xyz langsung", "code dan state asal", "Diarahkan ke /login dengan pesan \"Google sign-in failed\"; tidak login", H, NEG),
        ("Login", "Login dengan email dan password", ANY, "Akun email terdaftar", "1. Buka /login\n2. Isi email dan password\n3. Klik Sign in", "email + password benar", "Masuk ke Dashboard", H, POS),
        ("Login", "Password salah", ANY, "Akun email terdaftar", "1. Isi email benar, password salah\n2. Sign in", "password salah", "Pesan error, tetap di halaman login", H, NEG),
        ("Password", "Forgot password", ANY, "Akun email terdaftar", "1. /login > Forgot password?\n2. Isi email > Send reset link\n3. Buka link di email\n4. Isi password baru dua kali", "password baru", "Pesan netral tampil; email berisi link; setelah simpan diarahkan ke login dan password baru berlaku", H, POS),
        ("Password", "Email tidak terdaftar", ANY, "-", "1. Forgot password? dengan email asal", "email tak terdaftar", "Pesan yang sama seperti email terdaftar; tidak ada email terkirim", M, NEG),
        ("Password", "Link reset dipakai ulang / kedaluwarsa", ANY, "Link sudah dipakai atau > 1 jam", "1. Buka link reset", "-", "\"Invalid or expired link\" dengan ajakan minta link baru", H, NEG),
        ("Password", "Sesi lama keluar setelah reset", ANY, "Login di 2 browser", "1. Reset password dari browser A\n2. Muat ulang browser B", "-", "Browser B diarahkan ke login", H, NEG),
        ("Login", "Halaman tanpa login dialihkan", ANY, "Belum login", "1. Buka /tasks langsung", "-", "Dialihkan ke /login", H, NEG),
        ("Sidebar", "Tombol akun selalu terlihat", ANY, "Halaman panjang, mis. List dengan banyak task", "1. Buka Tasks > List\n2. Scroll ke bawah, lalu ke atas", "-", "Tombol akun tetap di kiri bawah layar; hanya isi halaman yang bergeser", M, POS),
        ("Logout", "Sign out", ANY, "Sudah login", "1. Klik nama di kiri bawah\n2. Pilih Sign out", "-", "Kembali ke /login; /dashboard tidak bisa dibuka lagi tanpa login", M, POS),
        ("Workspace", "Buat workspace baru", ANY, "Sudah login", "1. Klik nama workspace kiri atas\n2. Create workspace\n3. Isi nama, simpan", "\"QA Workspace\"", "Workspace baru aktif, user menjadi Owner", M, POS),
        ("Workspace", "Pindah workspace", ANY, "Punya ≥2 workspace", "1. Klik nama workspace\n2. Pilih workspace lain", "-", "Data (task, project) berganti sesuai workspace", M, POS),
        ("Workspace", "Edit nama workspace", f"{OWN}/{ADM}", "-", "1. Menu workspace > Settings\n2. Ubah nama, simpan", "\"Acme QA\"", "Nama baru tampil di sidebar", L, POS),
        ("Profil", "Ubah nama dan foto", ANY, "-", "1. Menu user > Profile\n2. Ubah nama dan URL foto\n3. Simpan", "nama baru", "Nama dan avatar berubah di sidebar dan komentar", L, POS),
    ]),
    ("ROLE", "Roles & Guest", [
        ("Role", "Owner bisa mengubah role Owner lain", OWN, "Ada 2 Owner", "1. Members\n2. Ubah role Owner kedua ke Admin", "-", "Role berubah", H, POS),
        ("Role", "Admin tidak bisa memberi role Owner", ADM, "-", "1. Members\n2. Buka pilihan role anggota", "-", "Opsi Owner tidak tersedia", H, NEG),
        ("Guest", "Guest hanya melihat project-nya", GST, "Guest anggota 1 project", "1. Login sebagai guest\n2. Buka Tasks dan Projects", "-", "Hanya task/project tempat guest ditambahkan yang tampil", H, POS),
        ("Guest", "Guest tidak bisa mengubah task", GST, "-", "1. Buka panel task\n2. Coba ubah status/judul", "-", "Field read-only; tidak ada tombol New task, quick add, timer, atau checkbox bulk", H, NEG),
        ("Guest", "Guest bisa berkomentar", GST, "-", "1. Buka panel task\n2. Tulis komentar", "\"Mohon dicek\"", "Komentar tersimpan", M, POS),
        ("Guest", "Menu tersembunyi untuk guest", GST, "-", "1. Lihat sidebar", "-", "My Work, Timesheet, Team Activity, Activity Log, Members, Analytics tidak tampil", H, NEG),
        ("Guest", "URL Analytics dibuka guest", GST, "-", "1. Buka /analytics langsung", "-", "Dialihkan ke Dashboard", M, NEG),
        ("Member", "Member hanya melihat project tempat ia ditambahkan", MEM, "Member di 1 dari 2 project", "1. Buka Tasks", "-", "Task project lain tidak tampil", H, POS),
        ("Manager", "Manager membuat project dan sprint", MGR, "-", "1. Projects > New project\n2. Sprints > New sprint", "-", "Berhasil dibuat", M, POS),
        ("Member", "Member tidak melihat Team Activity / Activity Log", MEM, "-", "1. Lihat sidebar\n2. Buka /activity", "-", "Menu tidak tampil; halaman menolak akses", M, NEG),
    ]),
    ("PRJ", "Projects", [
        ("Project", "Buat project", f"{OWN}/{ADM}/{MGR}", "-", "1. Projects > New project\n2. Isi nama dan key\n3. Simpan", "Web Redesign / WEB", "Project tampil di daftar dengan status Planning/Active", H, POS),
        ("Project", "Key project wajib", MGR, "-", "1. New project tanpa key\n2. Simpan", "key kosong", "Validasi menolak", M, NEG),
        ("Project", "Ubah status project", MGR, "Ada project", "1. Edit project\n2. Ubah status ke On Hold", "On Hold", "Badge status berubah; filter status project bekerja", M, POS),
        ("Project", "Filter status project", ANY, "Project beragam status", "1. Projects\n2. Pilih filter Archived", "-", "Hanya project Archived tampil; Clear mengembalikan semua", L, POS),
        ("Project", "Tambah anggota project", MGR, "-", "1. Edit project\n2. Tambah member", "member A", "Member A melihat task project itu", H, POS),
        ("Project", "Assign menambah anggota project", f"{OWN}/{ADM}/{MGR}", "User B bukan anggota project", "1. Assign task ke B\n2. Login sebagai B, klik notifikasinya", "-", "Task terbuka; B tercantum sebagai anggota project", H, POS),
        ("Project", "Member assign orang di luar project", MEM, "User B bukan anggota project", "1. Assign task ke B", "-", "Ditolak dengan pesan \"Not in this project: B…\"; assignee tidak berubah", H, NEG),
        ("Project", "Notifikasi setelah dikeluarkan dari project", MGR, "User B assignee task", "1. Keluarkan B dari project\n2. Ubah status task", "-", "B tidak mendapat notifikasi baru dari task itu", M, NEG),
        ("Project", "Hapus project", f"{OWN}/{ADM}", "Project uji", "1. Hapus project\n2. Konfirmasi", "-", "Project dan task-nya hilang; tercatat di Activity Log", M, POS),
        ("Project", "Hapus project dengan task bersama", f"{OWN}/{ADM}", "Task X utama A dan tambahan B; task Y hanya di A", "1. Hapus project A", "-", "Task X pindah ke B dengan nomor baru; task Y terhapus", H, POS),
        ("Workflow", "Status kustom", MGR, "-", "1. Project > Workflow\n2. Tambah status Backlog/Doing/Shipped (Shipped = done)\n3. Simpan", "3 status", "Board dan List memakai status baru", H, POS),
        ("Workflow", "Workflow tanpa status done ditolak", MGR, "-", "1. Simpan workflow tanpa kategori done", "Backlog, Doing", "Pesan error, tidak tersimpan", H, NEG),
        ("Field kustom", "Tambah field kustom", MGR, "-", "1. Project > Workflow > Custom fields\n2. Tambah field pilihan \"Env\"", "Env: dev/prod", "Field muncul di panel task project itu", M, POS),
    ]),
    ("DOC", "Docs", [
        ("Docs", "Buat dokumen dari template", MEM, "-", "1. Docs > New page\n2. Pilih Meeting notes, lokasi project\n3. Create", "-", "Dokumen terbuka dengan judul \"Meeting notes <tanggal>\" dan heading template", H, POS),
        ("Docs", "Simpan otomatis", MEM, "Dokumen terbuka", "1. Ketik isi\n2. Klik di luar editor\n3. Reload", "-", "Status \"Saved\"; isi tetap ada setelah reload", H, POS),
        ("Docs", "Sub-halaman", MEM, "Ada dokumen induk", "1. New page dengan \"Inside folder or page\" = induk", "-", "Tampil menjorok di bawah induk pada tree", M, POS),
        ("Docs", "Pindah project membawa sub-halaman", MEM, "Induk dengan 1 sub-halaman", "1. Ubah Location induk ke project lain", "-", "Induk dan sub-halaman pindah ke project baru", M, POS),
        ("Docs", "Tidak bisa jadi sub-halaman dirinya sendiri", MEM, "Induk dengan sub-halaman", "1. Set Parent page induk = sub-halamannya", "-", "Opsi tidak tersedia / API menolak 400", M, NEG),
        ("Docs", "Riwayat dan restore", MEM, "Dokumen diubah 2 kali oleh 2 orang", "1. History\n2. Restore versi lama", "-", "Isi kembali ke versi lama; tercatat di Activity Log", H, POS),
        ("Docs", "Konflik edit bersamaan", MEM, "User A dan B membuka dokumen yang sama", "1. A menyimpan\n2. B menyimpan tanpa reload", "-", "B mendapat peringatan dengan pilihan Reload / Overwrite", H, NEG),
        ("Docs", "Tautkan task", MEM, "-", "1. Link a task…\n2. Buka task itu", "-", "Panel task menampilkan baris Docs dengan link dokumen", M, POS),
        ("Docs", "Dokumen workspace", MEM, "-", "1. Buat dokumen di Workspace", "-", "Semua anggota non-guest bisa membacanya", M, POS),
        ("Docs", "Akses project", MEM, "Dokumen di project yang bukan milik member", "1. Login member\n2. Buka Docs", "-", "Dokumen tidak tampil; URL langsung memberi \"Doc not found\"", H, NEG),
        ("Docs", "Guest hanya dokumen yang ditandai", GST, "1 dokumen project ditandai Visible to guests, 1 tidak", "1. Login guest > Docs", "-", "Hanya dokumen bertanda yang tampil, read-only, tanpa tombol New page, New folder, dan Upload", H, NEG),
        ("Docs", "Hapus dokumen", MEM, "Induk dengan sub-halaman", "1. Hapus induk", "-", "Sub-halaman naik satu tingkat; entri doc_deleted di Activity Log", M, POS),
        ("Lampiran", "Upload lampiran dokumen", MEM, "Dokumen terbuka", "1. Klik Upload di Attachments (atau seret file)\n2. Pilih PDF dan gambar", "-", "Kedua file tampil dengan ukuran, pengunggah, tanggal; gambar dengan pratinjau", H, POS),
        ("Lampiran", "Buka dan unduh", ANY, "Dokumen dengan lampiran PDF dan .docx", "1. Klik PDF\n2. Klik .docx", "-", "PDF terbuka di tab baru; .docx terunduh", M, POS),
        ("Lampiran", "File terlalu besar", MEM, "-", "1. Upload file > 25 MB", "-", "Ditolak dengan pesan \"larger than 25 MB\"", M, NEG),
        ("Lampiran", "Guest hanya melihat", GST, "Dokumen Visible to guests dengan lampiran", "1. Login guest > buka dokumen", "-", "Lampiran bisa dibuka; tidak ada tombol Upload dan Delete", H, NEG),
        ("Lampiran", "Hapus lampiran orang lain", MEM, "Lampiran diunggah Owner", "1. Login member\n2. Buka dokumen", "-", "Tidak ada tombol Delete; API menolak 403", M, NEG),
        ("Lampiran", "Hapus dokumen", MEM, "Dokumen dengan lampiran", "1. Hapus dokumen", "-", "Lampiran ikut terhapus", M, POS),
        ("Repository", "Buat folder", MEM, "-", "1. Docs > New folder\n2. Isi nama, pilih lokasi\n3. Create", "-", "Folder tampil di sidebar (di atas halaman) dengan ikon folder", H, POS),
        ("Repository", "Upload ke folder", MEM, "Folder terbuka", "1. Seret PDF dan gambar ke area upload folder", "-", "Kedua file tampil di folder dan di sidebar dengan ikon sesuai jenisnya", H, POS),
        ("Repository", "Upload dengan seret ke sidebar", MEM, "-", "1. Seret file ke grup Workspace di sidebar", "-", "File tampil di tingkat teratas Workspace", M, POS),
        ("Repository", "Preview file", ANY, "File gambar, PDF, dan .docx", "1. Klik masing-masing file", "-", "Gambar dan PDF tampil langsung; .docx menampilkan tombol Download", M, POS),
        ("Repository", "File tidak bisa jadi induk", MEM, "Ada file", "1. New page, buka pilihan \"Inside folder or page\"", "-", "File tidak ada di pilihan; API menolak 400", M, NEG),
        ("Repository", "All files", MEM, "Ada lampiran task, lampiran halaman, dan file upload", "1. Docs > tab All files", "-", "Ketiganya tampil; sumber task berupa link nomor task; lokasi dan pengunggah benar", H, POS),
        ("Repository", "Filter All files", ANY, "-", "1. Cari nama file\n2. Filter jenis PDF\n3. Filter sumber On tasks", "-", "Daftar menyempit sesuai filter; jumlah file ikut berubah", M, POS),
        ("Repository", "Hapus lampiran task dari All files", MEM, "Lampiran task milik sendiri", "1. All files > hapus file itu", "-", "File hilang dari All files dan dari panel task", M, POS),
        ("Repository", "Batasi akses folder", MEM, "Folder berisi file", "1. Access > Only selected people\n2. Pilih member A", "-", "Ikon gembok tampil; member A, pembuat, Owner, Admin melihat folder dan isinya", H, POS),
        ("Repository", "Member di luar daftar", MEM, "Folder dibatasi tanpa member B", "1. Login member B > Docs dan All files", "-", "Folder dan seluruh isinya tidak tampil; URL langsung memberi \"Doc not found\"", H, NEG),
        ("Repository", "Hapus file orang lain", MEM, "File diupload Owner", "1. Login member\n2. Hapus file", "-", "Ditolak: hanya pengunggah, Owner, atau Admin", M, NEG),
        ("Repository", "Guest tidak bisa upload", GST, "-", "1. Login guest > Docs", "-", "Tidak ada tombol Upload / New folder; area drop tidak aktif", H, NEG),
        ("Docs", "Cari dokumen", ANY, "-", "1. Ctrl+K\n2. Ketik judul dokumen", "-", "Dokumen tampil di grup Docs dan bisa dibuka", M, POS),
    ]),
    ("GIT", "Nomor Task & Git", [
        ("Nomor task", "Nomor berurutan per project", MEM, "Project key WEB", "1. Buat 2 task di project WEB", "-", "Task bernomor WEB-n dan WEB-n+1; tampil di Board dan panel, tidak di baris List", H, POS),
        ("Nomor task", "Cari dengan nomor", ANY, "-", "1. Ctrl+K, ketik WEB-1\n2. Kotak Search tasks, ketik WEB-1", "WEB-1", "Task WEB-1 ditemukan", M, POS),
        ("Nomor task", "Link ?key=", ANY, "-", "1. Buka /tasks?key=WEB-1", "-", "Panel task WEB-1 terbuka", M, POS),
        ("Nomor task", "Pindah project", MEM, "Task WEB-3", "1. Pindahkan ke project API", "-", "Task dapat nomor API-n; /tasks?key=WEB-3 tetap membuka task itu", M, POS),
        ("Integrasi", "Aktifkan dan buat secret", f"{OWN}/{ADM}", "-", "1. Workspace settings › GitHub & GitLab\n2. Aktifkan\n3. Make a secret", "-", "URL webhook GitHub/GitLab tampil; secret tampil sekali", H, POS),
        ("Integrasi", "Tampilan dialog", f"{OWN}/{ADM}", "Integrasi aktif", "1. Buka Workspace settings", "-", "Dialog tidak melebar ke samping; URL webhook terpotong dengan …; tombol Save changes terlihat utuh; tombol salin menyalin URL lengkap", L, POS),
        ("Integrasi", "Member tidak bisa mengatur", MEM, "-", "1. Buka Workspace settings", "-", "Bagian GitHub & GitLab tidak tampil", M, NEG),
        ("GitHub", "Ping webhook", "Sistem", "Webhook terpasang", "1. GitHub kirim ping", "-", "Status 200 di GitHub › Recent deliveries", M, POS),
        ("GitHub", "Signature salah ditolak", "Sistem", "-", "1. Ubah secret di GitHub jadi salah\n2. Push", "-", "Delivery gagal 401; tidak ada link baru", H, NEG),
        ("GitHub", "Commit menyebut task", MEM, "-", "1. Commit \"WEB-1 tambah form\"\n2. Push", "-", "Commit tampil di Development task WEB-1", H, POS),
        ("GitHub", "Branch menyebut task", MEM, "-", "1. Push branch feature/WEB-1-login", "-", "Branch tampil di Development", M, POS),
        ("GitHub", "PR dibuka", MEM, "Task WEB-1 status To Do", "1. Buka PR berjudul \"WEB-1 login\"", "-", "PR tampil (open); task pindah ke In Progress", H, POS),
        ("GitHub", "PR di-merge dengan Fixes", MEM, "PR berisi \"Fixes WEB-1\"", "1. Merge PR", "-", "Label PR jadi merged; task Done; riwayat atas nama GitHub", H, POS),
        ("GitHub", "PR di-merge tanpa kata kunci", MEM, "PR hanya menyebut WEB-1", "1. Merge PR", "-", "Status task tidak berubah", M, NEG),
        ("GitHub", "Delivery ulang", "Sistem", "-", "1. Redeliver delivery yang sama", "-", "Tidak ada link atau perubahan ganda", M, NEG),
        ("GitLab", "Push ke main dengan Closes", MEM, "-", "1. Commit \"Closes WEB-2\" ke main\n2. Push", "-", "Commit tampil; task WEB-2 Done", H, POS),
        ("GitLab", "Token salah ditolak", "Sistem", "-", "1. Secret token salah di GitLab\n2. Test hook", "-", "401", H, NEG),
        ("GitLab", "Merge request", MEM, "-", "1. Buka MR \"WEB-3 api\"", "-", "MR tampil di Development; task ke In Progress", M, POS),
        ("Integrasi", "Otomatis dimatikan", f"{OWN}/{ADM}", "Auto-progress dan auto-done off", "1. Buka dan merge PR \"Fixes WEB-4\"", "-", "Link tampil; status task tidak berubah", M, NEG),
        ("Integrasi", "Integrasi nonaktif", "Sistem", "Integrasi dimatikan", "1. Push", "-", "Webhook mengembalikan 404; tidak ada link", M, NEG),
        ("Integrasi", "Nomor dari workspace lain", "Sistem", "Key ada di workspace lain saja", "1. Push commit menyebut key itu", "-", "Tidak ada link di workspace ini", M, NEG),
    ]),
    ("IMP", "Import", [
        ("Import", "Unduh template", MGR, "-", "1. Projects › Import tasks\n2. Excel / CSV › Download template", "-", "File SprintHub-Import-Template.xlsx terunduh dengan sheet Tasks dan Petunjuk", L, POS),
        ("Import", "Excel ke project yang ada", MGR, "Template terisi 3 baris", "1. Pilih file\n2. Pilih project WEB\n3. Import", "-", "3 task dibuat dengan nomor WEB-n berikutnya", H, POS),
        ("Import", "Pemetaan kolom", MGR, "Header berbahasa Indonesia", "1. Pilih file dengan kolom Judul, Tenggat\n2. Ubah pemetaan bila perlu", "-", "Kolom dikenali otomatis; preview mengikuti pemetaan", M, POS),
        ("Import", "Pemetaan status", MGR, "Status \"Selesai\" di file", "1. Lihat bagian Statuses\n2. Ubah ke Done", "-", "Task berstatus Done setelah import", M, POS),
        ("Import", "Ke project baru", MGR, "-", "1. Pilih + New project\n2. Isi nama dan key\n3. Import", "Nama: Migrasi, Key: MIG", "Project MIG dibuat dan berisi task", M, POS),
        ("Import", "Subtask lewat kolom Parent", MGR, "Baris dengan Parent = judul baris lain", "1. Import", "-", "Task menjadi subtask dari induknya", M, POS),
        ("Import", "Jira CSV", MGR, "Export CSV dari Jira", "1. Pilih Jira\n2. Pilih file\n3. Import", "-", "Summary, status, priority, assignee, label, estimate, dan parent terbaca", H, POS),
        ("Import", "ClickUp CSV", MGR, "Export CSV dari ClickUp", "1. Pilih ClickUp\n2. Import", "-", "Task Name, status, priority, due date, tags terbaca", H, POS),
        ("Import", "Trello JSON", MGR, "Export JSON board", "1. Pilih Trello\n2. Import", "-", "List jadi status, label jadi tag, checklist ikut; kartu arsip tidak diimpor", H, POS),
        ("Import", "Assignee tidak dikenal", MGR, "Kolom Assignees berisi nama bukan anggota", "1. Preview", "-", "Peringatan tampil; task dibuat tanpa assignee", M, NEG),
        ("Import", "Baris tanpa judul dan tanggal salah", MGR, "-", "1. Preview\n2. Import\n3. Download report", "-", "Baris dilewati dengan alasan; laporan .csv berisi baris itu", M, NEG),
        ("Import", "Lebih dari 2.000 baris", MGR, "File 2.001 baris", "1. Pilih file", "-", "Pesan error batas 2.000 baris; tidak ada task dibuat", M, NEG),
        ("Import", "File tidak didukung", MGR, "-", "1. Pilih file .pdf atau JSON bukan Trello", "-", "Pesan error; tidak ada task dibuat", L, NEG),
        ("Import", "Import dari halaman Tasks", MGR, "Filter project WEB aktif", "1. Tasks › Import", "-", "Dialog import terbuka dengan project WEB terpilih; setelah import, task tampil di daftar", M, POS),
        ("Import", "Member tidak bisa import", MEM, "-", "1. Buka Projects dan Tasks", "-", "Tombol Import tasks dan Import tidak tampil; API menolak 403", H, NEG),
        ("Import", "Tercatat di Activity Log", ADM, "Import selesai", "1. Buka Activity Log", "-", "Entri \"imported n tasks from …\"", L, POS),
    ]),
    ("LDR", "Leaderboard", [
        ("Leaderboard", "Buka menu", STAFF, "-", "1. Klik menu Leaderboard", "-", "Halaman tampil dengan tiga teratas, tabel peringkat, dan penjelasan poin", H, POS),
        ("Leaderboard", "Hitung poin task", MGR, "Member menyelesaikan 1 task Urgent dan 1 task Low dalam periode", "1. Buka Leaderboard, periode Last 7 days", "-", "Poin task member = 6 (5 + 1)", H, POS),
        ("Leaderboard", "Bonus tepat waktu", MGR, "Task Medium dengan due date besok diselesaikan hari ini", "1. Buka Leaderboard", "-", "Rincian poin menunjukkan bonus +1; kolom On time bertambah", M, POS),
        ("Leaderboard", "Task terlambat", MGR, "Task dengan due date kemarin diselesaikan hari ini", "1. Buka Leaderboard", "-", "Tidak ada bonus tepat waktu untuk task itu", M, NEG),
        ("Leaderboard", "Poin jam", MEM, "Catat waktu total 2 jam 30 menit dalam periode", "1. Buka Leaderboard", "-", "Poin jam = 2 (hanya jam penuh)", M, POS),
        ("Leaderboard", "Badge Finisher", MEM, "10 task selesai dalam periode", "1. Buka Leaderboard", "-", "Badge Finisher tampil di baris member", M, POS),
        ("Leaderboard", "Badge On time tidak didapat", MEM, "7 task dengan due date selesai, hanya 5 tepat waktu", "1. Buka Leaderboard", "-", "Badge On time tidak tampil (di bawah 90%)", M, NEG),
        ("Leaderboard", "Ganti periode", ANY, "Semua task selesai bulan ini", "1. Pilih periode Last month", "-", "Poin dari task bulan ini tidak dihitung", M, POS),
        ("Leaderboard", "Filter project", MGR, "-", "1. Pilih project WEB", "-", "Hanya task dan waktu di project WEB yang dihitung", M, POS),
        ("Leaderboard", "Project yang tidak bisa diakses", MEM, "Task selesai di project yang member tidak ikuti", "1. Buka Leaderboard", "-", "Task itu tidak menambah poin siapa pun di tampilan member", H, NEG),
        ("Leaderboard", "Guest tidak bisa membuka", GST, "-", "1. Lihat sidebar\n2. Buka /leaderboard", "-", "Menu tidak tampil; data tidak dimuat (API menolak 403)", H, NEG),
    ]),
    ("SPR", "Sprints", [
        ("Sprint", "Buat sprint", MGR, "Ada project", "1. Sprints > New sprint\n2. Isi nama, project, tanggal", "Sprint 1, 2 minggu", "Sprint tampil di daftar", H, POS),
        ("Sprint", "Ubah status sprint", MGR, "-", "1. Ubah status ke Active lalu Completed", "-", "Status berubah; filter status sprint bekerja", M, POS),
        ("Sprint", "Edit dan hapus sprint", MGR, "Sprint berisi task", "1. Hapus sprint\n2. Lihat task-nya di List", "-", "Task kembali ke backlog dengan label \"from Sprint 1\"", H, POS),
        ("Sprint", "Burndown", ANY, "Sprint dengan task dan points", "1. Buka burndown sprint\n2. Ganti unit task/points", "-", "Grafik ideal vs actual tampil", M, POS),
        ("Sprint", "Sprint points", MEM, "-", "1. Set sprint points di panel task", "5", "Total points sprint ikut berubah", L, POS),
    ]),
    ("TV", "Tasks - Views", [
        ("List", "Tampilan List per status", ANY, "Ada task", "1. Tasks > List", "-", "Task dikelompokkan per section status dengan jumlahnya", H, POS),
        ("List", "Urutan dan warna section", ANY, "Ada task di semua status", "1. Tasks > List", "-", "Urutan section: Done, In Progress, In Review, To Do; tiap section memakai warna statusnya", M, POS),
        ("List", "Subtask di bawah parent", ANY, "Parent dengan 2 subtask beda status", "1. Tasks > List", "-", "Subtask tampil menjorok di bawah parent dengan status masing-masing; tidak muncul lagi di section status lain", H, POS),
        ("List", "Lipat subtask", ANY, "Parent dengan subtask", "1. Klik ▾ di samping parent\n2. Klik ▸ lagi", "-", "Subtask tersembunyi lalu tampil kembali", M, POS),
        ("List", "Parent tersaring", ANY, "Parent To Do, subtask Done", "1. Filter status Done", "-", "Subtask tampil sendiri dengan keterangan \"↳ nama parent\"", M, NEG),
        ("Board", "Subtask di kartu parent", ANY, "Parent dengan 2 subtask, 1 selesai", "1. Tasks > Board\n2. Klik \"1/2 subtasks\" di kartu parent\n3. Klik salah satu subtask", "-", "Tidak ada kartu subtask terpisah; daftar subtask tampil di kartu; panel subtask terbuka", H, POS),
        ("List", "Section Done terlipat", ANY, "Ada task Done dan In Progress; browser baru", "1. Tasks > List\n2. Klik judul section Done\n3. Muat ulang", "-", "Done paling atas dan terlipat dengan jumlahnya; terbuka setelah diklik dan tetap terbuka setelah dimuat ulang; antar section ada jarak", H, POS),
        ("List", "Hanya ada task Done", ANY, "Filter yang hanya menghasilkan task Done", "1. Tasks > List", "-", "Section Done langsung terbuka", M, NEG),
        ("List", "Pilih kolom", ANY, "Layar lebar", "1. Klik Choose columns di kanan judul tabel\n2. Hapus centang Priority\n3. Muat ulang", "-", "Kolom Priority hilang di semua section dan baris Add task; tetap hilang setelah dimuat ulang", M, POS),
        ("List", "Tombol baris saat hover", MEM, "-", "1. Arahkan kursor ke baris task\n2. Tekan Tab ke tombolnya\n3. Buka di HP", "-", "Rename, Start timer, Open, Delete muncul saat hover atau fokus; di HP selalu tampil", M, POS),
        ("List", "Waktu melewati estimasi", ANY, "Task estimate 1 jam, tercatat 2 jam", "1. Lihat kolom Time / Estimate", "-", "\"2h\" berwarna merah di depan \"1h\"", M, NEG),
        ("List", "Isi Estimate di baris", MEM, "Layar lebar", "1. Klik angka kedua di kolom Time / Estimate\n2. Ketik \"1h 30m\", Enter\n3. Buka panel task", "4; 1.5; 1h 30m; 90m", "Tersimpan tanpa membuka task; panel menampilkan 1.5 jam; angka tanpa satuan dibaca sebagai jam", H, POS),
        ("List", "Estimate tidak valid", MEM, "-", "1. Klik Estimate\n2. Ketik \"abc\", Enter\n3. Ketik \"5\", Esc", "abc", "Muncul pesan format; nilai lama kembali; Esc tidak menyimpan", M, NEG),
        ("List", "Guest melihat Estimate", GST, "Task dengan estimate", "1. Tasks > List", "-", "Nilai tampil sebagai teks, tidak bisa diubah", M, NEG),
        ("List", "Judul panjang", ANY, "Task dengan judul lebih dari dua baris", "1. Tasks > List", "-", "Judul di samping checkbox, maksimal dua baris; tooltip menampilkan judul lengkap", M, POS),
        ("Sidebar", "Atur lebar sidebar", ANY, "Layar lebar", "1. Geser tepi kanan sidebar\n2. Muat ulang halaman", "-", "Lebar berubah dan tetap setelah dimuat ulang", M, POS),
        ("Sidebar", "Ciutkan sidebar", ANY, "Layar lebar", "1. Klik tombol di kiri Search\n2. Klik lagi", "-", "Sidebar menjadi ikon saja dengan tooltip nama menu, lalu kembali ke lebar semula", M, POS),
        ("List", "Group by project", ANY, "-", "1. Pilih \"Group by project\"", "-", "Task dikelompokkan per project; bisa collapse", M, POS),
        ("List", "Group by tag", ANY, "Task bertag", "1. Pilih \"Group by tag\"", "-", "Satu grup per tag; task tanpa tag di grup sendiri", M, POS),
        ("Board", "Pindah status dengan drag", MEM, "-", "1. Board\n2. Geser kartu ke kolom lain", "-", "Status task berubah; tercatat di activity", H, POS),
        ("Board", "Guest tidak bisa drag", GST, "-", "1. Board\n2. Coba geser kartu", "-", "Kartu tidak berpindah", M, NEG),
        ("Gantt", "Tampilan Gantt", ANY, "Task dengan start dan due date", "1. Gantt", "-", "Bar sesuai tanggal; panah dependency tampil, merah bila bentrok", M, POS),
        ("Calendar", "Task pada due date", ANY, "Task due hari ini", "1. Calendar", "-", "Task tampil di tanggal yang benar (tidak bergeser 1 hari di WIB)", H, POS),
        ("Calendar", "Drag ubah due date", MEM, "Task due tgl 14", "1. Calendar\n2. Geser task ke tgl 18", "-", "Due date jadi 18; toast muncul", H, POS),
        ("Calendar", "Drag menggeser start date", MEM, "Task start 10, due 14", "1. Geser ke tgl 16", "-", "Start date jadi 12 (ikut +2 hari)", M, POS),
        ("Workload", "Beban per orang", ANY, "-", "1. Workload", "-", "Task per assignee tampil", L, POS),
    ]),
    ("TF", "Tasks - Filter & Saved Views", [
        ("Filter", "Filter project/status/sprint/assignee", ANY, "-", "1. Pilih tiap filter bergantian", "-", "Hanya task yang cocok tampil", H, POS),
        ("Filter", "Filter Backlog", ANY, "Task tanpa sprint", "1. Sprint filter = Backlog", "-", "Hanya task tanpa sprint", M, POS),
        ("Filter", "Filter beberapa tag mode Any", ANY, "Task bertag #a, #b, #a#b", "1. Pilih tag #a dan #b\n2. Any tag", "-", "Ketiga task tampil", M, POS),
        ("Filter", "Filter beberapa tag mode All", ANY, "sama", "1. Pilih #a dan #b\n2. All tags", "-", "Hanya task dengan #a dan #b", M, POS),
        ("Filter", "Search tasks", ANY, "-", "1. Ketik sebagian judul", "\"pricing\"", "Daftar tersaring berdasarkan judul", M, POS),
        ("Filter", "Filter assignee tersimpan", ANY, "-", "1. Assignee = Assigned to me\n2. Reload", "-", "Filter tetap \"Assigned to me\"", L, POS),
        ("Saved view", "Simpan view pribadi", MEM, "-", "1. Board + search \"design\"\n2. Views > Save current view…\n3. Nama, Save", "Design board", "Tombol Views menampilkan nama view", H, POS),
        ("Saved view", "Buka view tersimpan", MEM, "View tersimpan", "1. Ubah ke List, kosongkan search\n2. Views > pilih view", "-", "Board dan search \"design\" kembali", H, POS),
        ("Saved view", "View default", MEM, "View tersimpan", "1. Klik ⭐ pada view\n2. Reload /tasks", "-", "View terbuka otomatis", M, POS),
        ("Saved view", "Link filter mengalahkan default", MEM, "Ada view default", "1. Ctrl+K > pilih project", "-", "Tasks terbuka dengan filter project, bukan view default", L, POS),
        ("Saved view", "View dibagikan", MGR, "-", "1. Save view dengan centang Share", "Team board", "Anggota lain melihat view di \"Shared with the workspace\"", H, POS),
        ("Saved view", "View pribadi tidak terlihat orang lain", MEM, "View pribadi user A", "1. Login user B\n2. Buka Views", "-", "View user A tidak tampil", H, NEG),
        ("Saved view", "Hanya pemilik yang mengubah/menghapus", MEM, "View shared milik orang lain", "1. Buka Views", "-", "Tidak ada ikon hapus dan menu Update untuk view orang lain", H, NEG),
        ("Saved view", "Guest tidak bisa share", GST, "-", "1. Save current view…", "-", "Checkbox Share tidak tampil; view pribadi tersimpan", M, NEG),
        ("Saved view", "Update view", MEM, "View milik sendiri aktif", "1. Ubah filter\n2. Views > Update \"…\"", "-", "Membuka view lagi memakai filter baru", M, POS),
    ]),
    ("TQ", "Tasks - Quick add & Bulk", [
        ("New task", "Buat task lengkap", MEM, "-", "1. New task\n2. Isi judul, project, 2 assignee, priority, due date, tag\n3. Simpan", "-", "Task tampil; assignee mendapat notifikasi", H, POS),
        ("New task", "Judul wajib", MEM, "-", "1. New task tanpa judul", "-", "Tidak bisa disimpan", M, NEG),
        ("Quick add", "Quick add di List", MEM, "-", "1. + Add task di section To Do\n2. Ketik judul, Enter\n3. Ketik judul kedua, Enter", "Quick one, Quick two", "Dua task berstatus To Do; input tetap fokus", H, POS),
        ("Quick add", "Pilih atribut di baris baru", MEM, "Ada 2 project", "1. List > + Add task\n2. Ketik judul; pilih Project, Status, Priority, Assignee, Due\n3. Klik Save", "-", "Task dibuat dengan semua nilai yang dipilih; judul kosong lagi dan pilihan lain tetap", H, POS),
        ("Quick add", "Ganti project dengan status berbeda", MEM, "Project B memakai status kustom", "1. + Add task di section In Progress\n2. Ganti Project ke B", "-", "Status berganti ke status B dengan kategori yang sama; menu Status hanya berisi status B", M, POS),
        ("Quick add", "Judul kosong di List", MEM, "-", "1. + Add task di List\n2. Pilih priority, tekan Enter tanpa judul", "-", "Tombol Save nonaktif; task tidak dibuat", M, NEG),
        ("Quick add", "Quick add di Board", MEM, "-", "1. + Add task di kolom Done", "Quick done", "Task muncul di kolom Done", H, POS),
        ("Quick add", "Mengikuti filter aktif", MEM, "Filter assignee = me, sprint = Sprint 1", "1. Quick add", "-", "Task baru ber-assignee saya dan di Sprint 1 (tetap terlihat)", M, POS),
        ("Quick add", "Esc menutup", MEM, "-", "1. Buka quick add\n2. Esc", "-", "Input tertutup tanpa membuat task", L, POS),
        ("Edit di baris", "Ganti judul", MEM, "Ada task di List", "1. Arahkan kursor ke baris, klik ikon pensil di samping judul\n2. Ketik judul baru, Enter", "Judul baru", "Judul berubah di baris tanpa membuka panel; tercatat di activity", H, POS),
        ("Edit di baris", "Batal atau judul kosong", MEM, "-", "1. Klik ikon pensil, ubah judul, Esc\n2. Klik lagi, kosongkan judul, Enter", "-", "Judul lama tetap", M, NEG),
        ("Edit di baris", "Pindah project", MEM, "Task dengan subtask dan sprint; anggota 2 project", "1. Klik kolom Project di baris\n2. Pilih project lain", "-", "Task dan subtask pindah tanpa membuka panel; sprint kosong; status disesuaikan bila tidak ada di project baru", H, POS),
        ("Edit di baris", "Project subtask tidak bisa diubah", MEM, "Task dengan subtask", "1. Klik kolom Project di baris subtask", "-", "Tidak ada menu; project mengikuti parent", M, NEG),
        ("Edit di baris", "Ubah status", MEM, "Task To Do", "1. Klik status di baris\n2. Pilih In Progress", "-", "Hanya status milik project task yang tampil; task pindah ke section In Progress", H, POS),
        ("Edit di baris", "Ubah priority", MEM, "-", "1. Klik priority di baris\n2. Pilih Urgent", "-", "Priority menjadi Urgent", H, POS),
        ("Edit di baris", "Alihkan assignee saat filter Assigned to me", MEM, "Filter Assigned to me", "1. Klik assignee di baris\n2. Lepas diri sendiri, pilih orang lain\n3. Tutup menu", "-", "Baris tetap tampil sampai menu ditutup; lalu assignee tersimpan dan task keluar dari filter", H, POS),
        ("Edit di baris", "Set dan hapus due date", MEM, "-", "1. Klik Due, pilih tanggal\n2. Klik lagi, pilih Clear", "-", "Tanggal tersimpan tepat (tidak bergeser 1 hari), lalu kosong", H, POS),
        ("Edit di baris", "Tag tidak bisa diubah di baris", MEM, "Task bertag dan task tanpa tag", "1. Arahkan kursor ke baris\n2. Klik tag\n3. Buka panel task, ubah tag", "-", "Di baris tag hanya tampil, tidak ada menu atau tombol + Tag; perubahan dari panel tampil di baris", M, NEG),
        ("Edit di baris", "Perubahan ditolak server", MEM, "Koneksi terputus", "1. Ubah priority di baris\n2. Sambungkan lagi dan muat ulang", "-", "Toast error; nilai lama tampil", M, NEG),
        ("Edit di baris", "Guest tidak bisa mengedit", GST, "-", "1. Buka List, klik project, status, dan due date", "-", "Tidak ada menu dan ikon pensil di samping judul", H, NEG),
        ("Bulk", "Pilih task dan section", MEM, "-", "1. Centang 2 task\n2. Centang checkbox section", "-", "Bar muncul dengan jumlah terpilih yang benar", H, POS),
        ("Bulk", "Ubah priority massal", MEM, "3 task terpilih", "1. Priority… > Urgent", "-", "3 task jadi Urgent; toast \"Updated 3 tasks\"", H, POS),
        ("Bulk", "Ubah status massal", MEM, "-", "1. Status… > In Review", "-", "Status berubah; activity tercatat per task", H, POS),
        ("Bulk", "Status tidak ada di project lain", MEM, "Task dari project status kustom ikut dipilih", "1. Status… > In Progress", "-", "Task lain berubah; task project kustom dilewati dan disebut di toast error", H, NEG),
        ("Bulk", "Sprint dari project lain", MEM, "Task 2 project dipilih", "1. Sprint… > sprint project A", "-", "Task project B dilewati dengan pesan", M, NEG),
        ("Bulk", "Tambah/hapus assignee", MEM, "-", "1. Add assignee… > A\n2. Remove assignee… > B", "-", "A ditambahkan, B dilepas di semua task", M, POS),
        ("Bulk", "Set dan kosongkan due date", MEM, "-", "1. Pilih tanggal di bar", "-", "Due date semua task berubah", M, POS),
        ("Bulk", "Hapus massal", MEM, "-", "1. Delete\n2. Konfirmasi", "-", "Task dan subtask terhapus; bar hilang", H, POS),
        ("Bulk", "Guest tidak bisa bulk", GST, "-", "1. Buka List", "-", "Tidak ada checkbox", H, NEG),
    ]),
    ("TD", "Task Detail", [
        ("Jadwal", "Peringatan jadwal dependency", MEM, "Task A due 20 Des; task B 18-19 Des menunggu A", "1. Buka task B", "-", "Peringatan merah \"Starts before A is due\" di bawah Dates; ikon merah di List; panah Gantt merah", H, POS),
        ("Jadwal", "Shift dates", MEM, "Seperti di atas", "1. Klik \"Shift dates\"", "-", "Task B menjadi 20-21 Des (durasi tetap); peringatan hilang", H, POS),
        ("Jadwal", "Mulai di hari due date", MEM, "Task B mulai 20 Des", "1. Buka task B", "-", "Tidak ada peringatan", M, POS),
        ("Jadwal", "Dependency selesai atau tanpa due date", MEM, "Task A Done, atau A tanpa due date", "1. Buka task B", "-", "Tidak ada peringatan", M, NEG),
        ("Panel", "Buka panel dan link", ANY, "-", "1. Klik judul task\n2. Salin URL dan buka di tab baru", "-", "Panel terbuka; URL ?task=ID membuka task yang sama", H, POS),
        ("Panel", "Ubah field otomatis tersimpan", MEM, "-", "1. Ubah status, priority, tanggal di panel\n2. Reload", "-", "Perubahan tetap tersimpan", H, POS),
        ("Panel", "Judul kosong ditolak", MEM, "-", "1. Hapus seluruh judul, klik di luar", "-", "Judul kembali ke nilai lama", M, NEG),
        ("Panel", "Next/previous", ANY, "List berisi ≥2 task", "1. Klik panah bawah/atas di panel", "-", "Task berikutnya/sebelumnya terbuka", L, POS),
        ("Beberapa project", "Tambah project tambahan", MEM, "Anggota project A dan B; task di A", "1. Buka task\n2. Also in > pilih B\n3. Tasks > filter project B", "-", "Task tampil di filter A dan B; +B tampil di List dan Board; status dan nomor tetap milik A; subtask ikut", H, POS),
        ("Beberapa project", "Buat task di beberapa project", MEM, "Anggota 2 project", "1. New task\n2. Pilih Project A, Also in projects B\n3. Simpan", "-", "Task tampil di kedua project; \"Group by project\" menampilkannya di kedua grup", H, POS),
        ("Beberapa project", "Anggota project tambahan mengubah task", MEM, "User hanya anggota B; task utama A, tambahan B", "1. Buka task\n2. Ubah status", "-", "Status project A tampil dan tersimpan", H, POS),
        ("Beberapa project", "Anggota project tambahan menghapus atau memindahkan", MEM, "Seperti di atas", "1. Buka menu ⋯ dan field Project", "-", "Delete task tidak ada dan Project nonaktif; API menolak 403", H, NEG),
        ("Beberapa project", "Guest project tambahan", GST, "Guest anggota B", "1. Buka task", "-", "Task terlihat, semua field nonaktif", M, NEG),
        ("Beberapa project", "Project tambahan subtask", MEM, "Ada subtask", "1. Buka subtask", "-", "Also in nonaktif; mengikuti parent", M, NEG),
        ("Subtask", "Tambah dan selesaikan subtask", MEM, "-", "1. Tambah subtask\n2. Centang", "-", "Badge x/y subtasks di List terbarui", M, POS),
        ("Checklist", "Checklist", MEM, "-", "1. Tambah 3 item\n2. Centang 1", "-", "Progres 1/3 tersimpan", M, POS),
        ("Dependency", "Task menunggu task lain", MEM, "2 task", "1. Tambah \"waiting on\" task B", "-", "Ikon gembok di task A sampai B selesai", M, POS),
        ("Komentar", "Komentar dengan @mention", MEM, "-", "1. Tulis komentar dengan @nama", "@Admin", "Admin mendapat notifikasi di tab Mentions", H, POS),
        ("Komentar", "Balas dan resolve komentar", MEM, "-", "1. Reply komentar\n2. Tugaskan ke orang, lalu resolve", "-", "Penulis komentar induk dapat notifikasi; komentar resolved hilang dari My Work", M, POS),
        ("Lampiran", "Unggah lampiran", MEM, "-", "1. Upload file < 25 MB", "PDF 2 MB", "File tampil dan bisa diunduh", H, POS),
        ("Lampiran", "File > 25 MB ditolak", MEM, "-", "1. Upload file 26 MB", "26 MB", "Pesan error, tidak tersimpan", M, NEG),
        ("Aktivitas", "Riwayat perubahan task", ANY, "-", "1. Ubah beberapa field\n2. Lihat Activity", "-", "Tiap perubahan tercatat dengan nama, nilai lama/baru, waktu", M, POS),
        ("Aksi", "Duplicate, Save as template, Copy link", MEM, "-", "1. Menu ⋯ > Duplicate\n2. Save as template\n3. Copy link", "-", "Salinan dibuat; template tersedia di New task; link tersalin", M, POS),
        ("Aksi", "Halaman penuh", ANY, "-", "1. Klik ikon halaman penuh", "-", "/tasks/ID terbuka", L, POS),
        ("Watcher", "Watch task", MEM, "-", "1. Klik ikon mata\n2. User lain mengubah task", "-", "Notifikasi masuk", M, POS),
        ("Recurring", "Task berulang harian", MEM, "-", "1. New task Repeat = Daily, start hari ini\n2. Tunggu cron 00:05 WIB (atau panggil endpoint cron)", "Daily standup", "Task baru tanggal berikutnya dibuat sekali, menyalin task terakhir", H, POS),
        ("Recurring", "Cron dipanggil ulang", "Sistem", "Cron sudah jalan hari ini", "1. Panggil spawn-recurring lagi", "-", "Tidak ada duplikat task", H, NEG),
    ]),
    ("TIME", "Time Tracking & Timesheet", [
        ("Timer", "Mulai dan hentikan timer", MEM, "-", "1. ▶ di task\n2. Tunggu 1 menit\n3. ■ di header", "-", "Waktu tercatat di task dan Time", H, POS),
        ("Timer", "Pindah timer menyimpan waktu", MEM, "Timer task A berjalan", "1. ▶ di task B", "-", "Waktu task A tersimpan; toast menyebut task sebelumnya; timer B berjalan", H, POS),
        ("Timer", "Timer memindahkan task To Do ke In Progress", MEM, "Task milik sendiri berstatus To Do", "1. Klik ▶ di task\n2. Lihat status task\n3. Buka Team Activity sebagai Manager", "-", "Status menjadi In Progress (status aktif pertama project); tercatat di Activity; task tampil di In progress pada Team Activity", H, POS),
        ("Timer", "Timer membuka lagi task Done", MEM, "Task berstatus Done", "1. Klik ▶ di task", "-", "Timer berjalan; status kembali ke In Progress; tercatat di Activity", M, POS),
        ("Timer", "Done menghentikan timer", MEM, "Timer berjalan di task", "1. Ubah status task menjadi Done (ulangi dari List, Board, panel, dan bulk edit)", "-", "Toast \"Timer stopped\" dengan waktu tersimpan; header \"No active timer\"; waktu masuk Timesheet", H, POS),
        ("Timer", "Done oleh orang lain", MEM, "Timer A berjalan di task; B juga anggota project", "1. B mengubah status menjadi Done\n2. Pada konfirmasi yang menyebut nama A, klik OK\n3. A menunggu 1 menit", "-", "Timer A berhenti dan waktunya tersimpan; A mendapat notifikasi", H, POS),
        ("Timer", "Batal menandai Done saat orang lain memakai timer", MEM, "Timer A berjalan di task; B juga anggota project", "1. B mengubah status menjadi Done (ulangi dari List, Board, panel, dan bulk edit)\n2. Klik Cancel pada konfirmasi", "-", "Status tidak berubah; timer A tetap berjalan; pesan \"Status not changed\"", H, NEG),
        ("Timer", "Done tanpa konfirmasi", MEM, "Hanya timer sendiri yang berjalan di task", "1. Ubah status menjadi Done", "-", "Tidak ada konfirmasi; timer sendiri berhenti dan waktunya tersimpan", M, POS),
        ("Timer", "Done tidak menghentikan timer task lain", MEM, "Timer berjalan di task A (atau di subtask)", "1. Ubah task B (atau parent-nya) menjadi Done\n2. Ubah task A menjadi In Review", "-", "Timer tetap berjalan", M, NEG),
        ("Timer", "Pindah cepat dari header", MEM, "Timer berjalan di task A; task B In Progress milik sendiri", "1. Klik timer di header\n2. Pilih task B", "-", "Timer pindah ke task B mulai dari 00:00; toast menyebut waktu task A tersimpan; task A tidak ada di daftar saat timernya berjalan", H, POS),
        ("Timer", "Mulai timer dari header", MEM, "Tidak ada timer berjalan; ada task In Progress milik sendiri", "1. Klik \"No active timer\"\n2. Pilih task", "-", "Timer berjalan di task itu", H, POS),
        ("Timer", "Isi daftar pindah cepat", MEM, "Ada task To Do, Done, dan task In Progress milik orang lain", "1. Klik timer di header", "-", "Task tersebut tidak tampil; bila tidak ada task lain, muncul \"No other tasks in progress assigned to you.\"", M, NEG),
        ("Timer", "Guest tidak bisa memulai dari header", GST, "-", "1. Klik \"No active timer\" di header", "-", "Tidak ada menu yang terbuka", M, NEG),
        ("Timer", "Klik start berkali-kali", MEM, "Tidak ada timer berjalan", "1. Klik ▶ di List beberapa kali dengan cepat\n2. ■ di header\n3. Muat ulang halaman", "-", "Toast \"Timer started\" tampil; hanya satu timer berjalan; setelah ■ tidak ada timer tersisa di header dan Team Activity", H, NEG),
        ("Timer", "Pertanyaan setelah 2 jam", MEM, "Timer berjalan lebih dari 2 jam", "1. Lihat header\n2. Klik \"Still working\"", "-", "Pertanyaan \"Still working on ...?\" muncul; setelah dijawab hilang, timer tetap berjalan, dan ditanyakan lagi 2 jam kemudian", H, POS),
        ("Timer", "Berhenti lebih awal", MEM, "Timer berjalan lebih dari 2 jam", "1. Klik \"I stopped earlier…\"\n2. Isi jam 1 jam setelah timer mulai\n3. Klik \"Stop timer\"", "-", "Timer berhenti; hanya 1 jam yang tersimpan", H, POS),
        ("Timer", "Jam berhenti sebelum timer mulai", MEM, "Timer berjalan lebih dari 2 jam", "1. Klik \"I stopped earlier…\"\n2. Isi jam sebelum timer mulai", "-", "Pesan \"Choose a time after ...\"; tombol \"Stop timer\" tidak aktif", M, NEG),
        ("Timer", "Berhenti otomatis setelah 6 jam", MEM, "Timer berjalan 6 jam, termasuk yang sudah dijawab \"Still working\"", "1. Tunggu 1 menit\n2. Buka notifikasi\n3. Edit waktu di panel task, lalu Save", "-", "Timer berhenti; 6h 0m tersimpan; ada notifikasi; tanda \"Check time\" tampil di panel dan Timesheet, lalu hilang setelah Save", H, POS),
        ("Timer", "Tidak ditanya sebelum 2 jam", MEM, "Timer berjalan kurang dari 2 jam dan belum diingatkan", "1. Lihat header", "-", "Tidak ada pertanyaan", M, NEG),
        ("Timer", "Waktu manual mundur", MEM, "-", "1. Panel task > tambah waktu\n2. Isi \"1h 30m\" tanggal kemarin", "1h 30m", "Entri 90 menit di tanggal kemarin", H, POS),
        ("Timer", "Format durasi salah", MEM, "-", "1. Isi durasi \"abc\"", "abc", "Ditolak dengan pesan", M, NEG),
        ("Timer", "Edit dan hapus entri sendiri", MEM, "-", "1. Edit durasi entri\n2. Hapus entri", "-", "Total waktu task terbarui; tercatat di Activity Log", M, POS),
        ("Timer", "Tidak bisa ubah entri orang lain", MEM, "Entri milik user lain", "1. Lihat entri di panel", "-", "Tombol edit/hapus tidak tersedia", M, NEG),
        ("Timesheet", "Rekap per orang per hari", STAFF, "Ada entri waktu", "1. Timesheet\n2. Pilih rentang minggu ini", "-", "Jam per orang per hari dan total benar", H, POS),
    ]),
    ("MW", "My Work", [
        ("My Work", "Pengelompokan task", MEM, "Task saya: due kemarin, hari ini, Jumat, bulan depan, tanpa due", "1. Buka My Work", "-", "Masuk Overdue, Today, This week, Later, No due date", H, POS),
        ("My Work", "Task selesai tidak tampil", MEM, "Task saya status Done", "1. My Work", "-", "Task Done tidak tampil", M, NEG),
        ("My Work", "Komentar ditugaskan", MEM, "Komentar ditugaskan ke saya", "1. My Work", "-", "Muncul di \"Comments assigned to you\"; hilang setelah resolved", M, POS),
        ("My Work", "Buka task", MEM, "-", "1. Klik task", "-", "Panel detail terbuka", M, POS),
        ("My Work", "Guest tidak punya My Work", GST, "-", "1. Lihat sidebar", "-", "Menu My Work tidak tampil", L, NEG),
    ]),
    ("INB", "Inbox & Notifikasi", [
        ("Bell", "Jumlah belum dibaca", MEM, "Ada notifikasi baru", "1. Lihat ikon lonceng", "-", "Badge angka sesuai jumlah unread", H, POS),
        ("Bell", "Buka notifikasi", MEM, "-", "1. Klik lonceng\n2. Klik notifikasi", "-", "Task terbuka; notifikasi jadi read", M, POS),
        ("Inbox", "View all in Inbox", MEM, "-", "1. Lonceng > View all in Inbox", "-", "Halaman /inbox terbuka", M, POS),
        ("Inbox", "Tab Mentions", MEM, "Ada @mention", "1. Tab Mentions", "-", "Hanya notifikasi mention", H, POS),
        ("Inbox", "Tab Assigned to me", MEM, "Ditugaskan task baru", "1. Tab Assigned to me", "-", "Notifikasi penugasan tampil", H, POS),
        ("Inbox", "Tab Unread dan Mark read", MEM, "-", "1. Tab Unread\n2. Mark read satu item\n3. Mark all as read", "-", "Item hilang dari Unread; badge lonceng ikut berkurang", M, POS),
        ("Inbox", "Load older", MEM, ">50 notifikasi", "1. Scroll ke bawah\n2. Load older", "-", "Notifikasi lama dimuat tanpa duplikat", L, POS),
        ("Reminder", "Pengingat due today/tomorrow", MEM, "Task saya due hari ini dan besok", "1. Jalankan cron due-reminders (07:00 WIB)\n2. Tab Deadlines", "-", "\"Due today\" dan \"Due tomorrow\" tampil", H, POS),
        ("Reminder", "Pengingat overdue", MEM, "Task due kemarin, belum selesai", "1. Jalankan cron", "-", "\"Overdue since …\" tampil", H, POS),
        ("Reminder", "Tidak dobel di hari yang sama", "Sistem", "Cron sudah jalan hari ini", "1. Jalankan cron lagi", "-", "Tidak ada pengingat ganda", H, NEG),
        ("Reminder", "Task selesai tidak diingatkan", "Sistem", "Task due besok status Done", "1. Jalankan cron", "-", "Tidak ada pengingat", M, NEG),
        ("Reminder", "Tanpa assignee ke pembuat", "Sistem", "Task tanpa assignee due hari ini", "1. Jalankan cron", "-", "Pembuat task menerima pengingat", M, POS),
        ("Reminder", "Cron tanpa secret", "Sistem", "-", "1. POST /api/cron/due-reminders tanpa header Authorization", "-", "401 Unauthorized", H, NEG),
    ]),
    ("SRC", "Search & Shortcut", [
        ("Search", "Ctrl+K membuka pencarian", ANY, "-", "1. Tekan Ctrl+K / ⌘K", "-", "Dialog pencarian terbuka; tekan lagi menutup", H, POS),
        ("Search", "Cari dan buka task", ANY, "-", "1. Ketik judul\n2. Enter", "standup", "Tasks terbuka dengan panel task itu", H, POS),
        ("Search", "Pilih project/sprint/orang", ANY, "-", "1. Cari nama project\n2. Pilih", "Web Redesign", "Tasks terbuka dengan filter project itu", M, POS),
        ("Search", "Tombol Search di header", ANY, "-", "1. Klik kotak Search", "-", "Dialog pencarian terbuka", L, POS),
        ("Search", "Guest tidak melihat People/New task", GST, "-", "1. Ctrl+K", "-", "Tidak ada grup People dan aksi New task", M, NEG),
        ("Shortcut", "C membuat task", MEM, "-", "1. Tekan C (bukan di input)", "-", "Form New task terbuka", M, POS),
        ("Shortcut", "G lalu M/I/D/T/B/H", MEM, "-", "1. Tekan G lalu M (ulangi untuk I, D, T, B, H)", "-", "Pindah ke My Work, Inbox, Dashboard, List, Board, Help", M, POS),
        ("Shortcut", "J/K/E di panel", MEM, "Panel terbuka", "1. J\n2. K\n3. E", "-", "Task berikutnya, sebelumnya, lalu judul siap diedit", M, POS),
        ("Shortcut", "? daftar shortcut", ANY, "-", "1. Tekan ?", "-", "Dialog Keyboard shortcuts tampil", L, POS),
        ("Shortcut", "Tidak aktif saat mengetik", MEM, "-", "1. Klik kotak Search tasks\n2. Ketik \"c\" dan \"g\"", "-", "Huruf masuk ke input; tidak ada navigasi", H, NEG),
    ]),
    ("ANL", "Dashboard & Analytics", [
        ("Analytics", "Task di beberapa project", MGR, "1 task di project A dan B", "1. Pilih project A, lalu B\n2. Pilih All projects", "-", "Task dihitung di A dan di B, tetapi hanya sekali di All projects", M, POS),
        ("Dashboard", "Statistik ringkas", ANY, "-", "1. Dashboard", "-", "Total, Completed, Completion rate, Hours logged sesuai data", H, POS),
        ("Dashboard", "Activity trend dua grafik", ANY, "Ada task selesai dan waktu tercatat minggu ini", "1. Dashboard\n2. Arahkan kursor ke satu tanggal di Activity trend", "-", "Tasks completed dan Hours logged tampil sebagai dua grafik batang dengan skala sendiri; tooltip muncul di keduanya untuk tanggal yang sama", H, POS),
        ("Analytics", "Activity trend per minggu", STAFF, "-", "1. Analytics\n2. Pilih Last 30 days, lalu This year", "-", "Last 30 days per hari; This year per minggu bila lebih dari 31 hari, total tetap sama", M, POS),
        ("Analytics", "Task selesai sebelum pukul 07.00 WIB", STAFF, "Task diselesaikan pukul 00.00-07.00 WIB", "1. Lihat Activity trend", "-", "Task dihitung di hari itu, bukan hari sebelumnya", M, NEG),
        ("Analytics", "Filter periode", STAFF, "-", "1. Analytics\n2. Pilih Last 7 days, This month, Custom range", "-", "Angka dan grafik berubah sesuai periode", H, POS),
        ("Analytics", "Laporan per project", STAFF, "-", "1. Pilih project", "-", "Tabel timesheet, assignee, sprint, overdue tampil", H, POS),
        ("Analytics", "Ekspor CSV", STAFF, "-", "1. Export CSV", "-", "File CSV terunduh, isi sesuai tabel", M, POS),
        ("Analytics", "Ekspor PDF", STAFF, "-", "1. Export PDF (juga saat dark mode)", "-", "PDF terunduh dengan latar terang", M, POS),
    ]),
    ("ACT", "Activity Log & Team", [
        ("Activity Log", "Semua perubahan tercatat", LEADS := f"{OWN}/{ADM}/{MGR}", "-", "1. Ubah task\n2. Buka Activity Log", "-", "Entri baru dengan nama, aksi, waktu", H, POS),
        ("Activity Log", "Task terhapus tetap tercatat", LEADS, "-", "1. Hapus task\n2. Activity Log", "-", "Entri \"deleted\" tampil dengan judul task", H, POS),
        ("Activity Log", "Filter orang dan project", LEADS, "-", "1. Pilih orang dan project", "-", "Log tersaring", M, POS),
        ("Team Activity", "Durasi timer berjalan akurat", LEADS, "Ada anggota dengan timer berjalan", "1. Buka Team Activity\n2. Biarkan terbuka 2 menit\n3. Bandingkan dengan timer di header anggota itu", "-", "Durasi sama (selisih beberapa detik) dan bertambah 1 detik per detik", M, POS),
        ("Team Activity", "Warna timer lama", LEADS, "Ada timer 1 jam, 3 jam, dan 5,5 jam", "1. Buka Team Activity", "-", "1 jam: \"Working on\"; 3 jam: kuning \"Running > 2h\"; 5,5 jam: merah \"Running > 5h\"; kartu \"Running > 2h\" menampilkan 2", M, POS),
        ("Team Activity", "Ingatkan pemilik timer", LEADS, "Timer anggota berjalan lebih dari 2 jam", "1. Klik Remind", "-", "Anggota mendapat notifikasi dan email; tombol menjadi Reminded dan tidak aktif selama 1 jam", H, POS),
        ("Team Activity", "Email pengingat timer", LEADS, "Timer anggota berjalan lebih dari 2 jam; email server aktif", "1. Klik Remind\n2. Anggota membuka emailnya dan klik \"Open the task\"", "-", "Email menyebut nama pengirim, judul task, jam mulai, dan jam berhenti otomatis (WIB); tombolnya membuka task", H, POS),
        ("Team Activity", "Email tidak dobel", LEADS, "Remind sudah diklik kurang dari 1 jam lalu", "1. Manager lain membuka Team Activity", "-", "Tombol Reminded tidak aktif; tidak ada email kedua", M, NEG),
        ("Team Activity", "Remind tidak tersedia", LEADS, "Timer sendiri lebih dari 2 jam; timer anggota yang baru dijawab \"Still working\"", "1. Lihat kedua timer", "-", "Tidak ada tombol Remind; timer anggota bertanda \"Confirmed\"", M, NEG),
        ("Team Activity", "Timer berjalan tampil di Timesheet", LEADS, "Ada anggota dengan timer berjalan dan belum punya waktu tersimpan", "1. Lihat Working on di Team Activity\n2. Buka Timesheet minggu ini\n3. Anggota menekan ■, tunggu 1 menit", "-", "Anggota dan task-nya tampil di Timesheet dengan tanda Running; setelah dihentikan tanda hilang dan waktu tidak terhitung dua kali", H, POS),
        ("Timesheet", "Member tidak melihat timer orang lain", MEM, "Anggota lain punya timer berjalan", "1. Buka Timesheet", "-", "Hanya waktu dan timer milik sendiri yang tampil", H, NEG),
        ("Team Activity", "Workload capacity sisa minggu ini", LEADS, "Anggota punya task aktif: Estimate 10 jam, tercatat 4 jam; dan task To Do dengan due date bulan depan: Estimate 20 jam", "1. Lihat Workload capacity anggota itu", "-", "Tampil 6.0h left / 40h dan 15%; task bulan depan tidak dihitung", H, POS),
        ("Team Activity", "Workload di atas 100%", LEADS, "Sisa estimasi minggu ini 52 jam", "1. Lihat Workload capacity", "52 jam", "Tampil 130% berwarna oranye; bar penuh dan tidak melewati batas", M, POS),
        ("Team Activity", "Task tanpa Estimate", LEADS, "Anggota punya 2 task minggu ini, 1 tanpa Estimate", "1. Lihat Workload capacity", "-", "Tampil \"1 of 2 tasks have no estimate\"", M, NEG),
        ("Team Activity", "Ringkasan per anggota", LEADS, "-", "1. Team Activity", "-", "Task dan jam per anggota tampil", M, POS),
    ]),
    ("MBR", "Members & Invite", [
        ("Invite", "Undang lewat email", f"{OWN}/{ADM}", "SMTP aktif", "1. Members > Invite\n2. Isi email dan role", "qa+1@contoh.com, Member", "Email undangan terkirim; undangan tampil pending", H, POS),
        ("Invite", "Terima undangan", ANY, "Link undangan", "1. Buka link\n2. Login", "-", "Bergabung ke workspace dengan role sesuai", H, POS),
        ("Invite", "Link undangan tidak valid", ANY, "-", "1. Buka /accept-invite/xxx", "token salah", "Pesan undangan tidak valid", M, NEG),
        ("Invite", "Resend invite", f"{OWN}/{ADM}", "Member berstatus Invited", "1. Members > ⋯ > Resend invite", "-", "Toast terkirim; link baru berfungsi, link lama \"Invalid or expired invite\"", H, POS),
        ("Invite", "Cancel invite", f"{OWN}/{ADM}", "Member berstatus Invited", "1. ⋯ > Cancel invite\n2. Konfirmasi", "-", "Baris hilang; link undangan tidak berlaku", M, POS),
        ("Members", "Send password reset", f"{OWN}/{ADM}", "Member aktif", "1. ⋯ > Send password reset", "-", "Toast terkirim; member menerima email link reset", M, POS),
        ("Members", "Remove from workspace", f"{OWN}/{ADM}", "Member ditugaskan di task dan timer berjalan", "1. ⋯ > Remove from workspace\n2. Konfirmasi", "-", "Member hilang dari daftar; task menjadi tanpa dia; timer tersimpan sebagai entri; tercatat di Activity Log", H, POS),
        ("Members", "Admin vs Owner", ADM, "-", "1. Lihat baris Owner", "-", "Tidak ada menu ⋯ untuk Owner; API menolak 403", H, NEG),
        ("Members", "Hapus diri sendiri / Owner terakhir", OWN, "Satu-satunya Owner", "1. Lihat baris sendiri", "-", "Tidak ada menu ⋯ di baris sendiri; API menolak 400", M, NEG),
        ("Members", "Member yang dihapus", MEM, "Baru saja dihapus", "1. Muat ulang aplikasi", "-", "Workspace itu tidak bisa dibuka lagi", H, NEG),
        ("Members", "Ubah role anggota", f"{OWN}/{ADM}", "-", "1. Members\n2. Ubah role member ke Manager", "-", "Role berubah; toast konfirmasi; menu Manager muncul untuk anggota itu", M, POS),
    ]),
    ("ADM", "All Users (superadmin)", [
        ("All Users", "User baru lewat Google terlihat", "Superadmin", "Akun Google yang belum pernah login", "1. Login Google dengan akun baru\n2. Login sebagai superadmin, buka All Users", "-", "Akun baru di baris teratas dengan Sign-in Google, workspace, role, dan tanggal daftar", H, POS),
        ("All Users", "Cari user", "Superadmin", "-", "1. Ketik nama, email, atau nama workspace", "-", "Daftar tersaring", M, POS),
        ("All Users", "Add to workspace", "Superadmin", "User bukan anggota workspace X", "1. ⋯ > Add to workspace\n2. Pilih X dan role Member", "-", "Workspace X muncul di akun user; tercatat di Activity Log X", H, POS),
        ("All Users", "Disable account", "Superadmin", "User sedang login dengan timer berjalan", "1. ⋯ > Disable account, konfirmasi\n2. User memuat ulang, lalu mencoba login dengan password dan Google", "-", "User keluar; login ditolak dengan \"This account is disabled\"; timer tersimpan", H, POS),
        ("All Users", "Enable account", "Superadmin", "Akun dinonaktifkan", "1. ⋯ > Enable account\n2. User login", "-", "Login berhasil; workspace dan task tetap ada", H, POS),
        ("All Users", "Bukan superadmin", OWN, "-", "1. Lihat sidebar\n2. Buka /all-users", "-", "Menu tidak ada; dialihkan ke Dashboard; API menolak 403", H, NEG),
        ("All Users", "Akun superadmin terlindungi", "Superadmin", "-", "1. Lihat baris superadmin", "-", "Tidak ada menu ⋯; API menolak 400", M, NEG),
        ("All Users", "Isi workspace lain", "Superadmin", "Workspace X tidak diikuti", "1. Lihat pemilih workspace", "-", "Workspace X tidak ada; API task-nya menolak 403", H, NEG),
        ("All Users", "Daftar dengan email superadmin", ANY, "Email superadmin belum terdaftar", "1. Sign up dengan email itu", "-", "Ditolak dengan pesan untuk memakai Continue with Google", H, NEG),
    ]),
    ("UI", "Dark mode & Help", [
        ("Tema", "Ganti ke Dark", ANY, "-", "1. Menu user > Dark", "-", "Seluruh halaman gelap dan tetap terbaca", M, POS),
        ("Tema", "Tema tersimpan", ANY, "Dark aktif", "1. Reload", "-", "Tetap Dark", L, POS),
        ("Tema", "System mengikuti OS", ANY, "-", "1. Pilih System\n2. Ubah tema OS", "-", "Tampilan mengikuti OS", L, POS),
        ("Help", "Panduan dan pencarian", ANY, "-", "1. Help\n2. Cari \"timer\"", "timer", "Hanya bagian yang memuat kata itu tampil", M, POS),
        ("Help", "Panduan sesuai role", GST, "-", "1. Login guest > Help", "-", "Bagian Analytics, My Work, Members tidak tampil", M, NEG),
        ("Help", "Release notes dan badge New", ANY, "Versi baru belum dibaca", "1. Lihat badge New di menu Help\n2. Buka tab Release notes", "-", "Versi terbaru di atas; badge New hilang", M, POS),
        ("Help", "Download test skenario", STAFF, "-", "1. Help\n2. Klik \"Download test skenario (.xlsx)\"", "-", "File SprintHub-Test-Scenarios.xlsx terunduh dan bisa dibuka di Excel", M, POS),
        ("Help", "Guest tidak bisa download", GST, "-", "1. Login guest > Help", "-", "Tombol download tidak tampil; API mengembalikan 403", M, NEG),
        ("Responsif", "Tampilan HP", ANY, "-", "1. Buka di lebar 375px", "-", "Menu jadi drawer; tabel bisa digeser", M, POS),
    ]),
]

COLUMNS = [("ID", 10), ("Fitur", 16), ("Skenario", 34), ("Role", 18), ("Prasyarat", 26), ("Langkah", 46),
           ("Data uji", 18), ("Hasil yang diharapkan", 46), ("Prioritas", 10), ("Tipe", 10), ("Status", 11), ("Catatan", 28)]
STATUSES = ["Belum", "Lulus", "Gagal", "Blocked"]
FONT = "Arial"
HEAD_FILL = PatternFill("solid", fgColor="4F46E5")
INPUT_FILL = PatternFill("solid", fgColor="FFF9DB")
THIN = Side(style="thin", color="D9DEE7")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def build(target):
    """Write the workbook to a path or a binary file object; return the number of scenarios."""
    wb = Workbook()
    summary = wb.active
    summary.title = "Ringkasan"
    for prefix, name, rows in MODULES:
        ws = wb.create_sheet(name)
        for c, (title, width) in enumerate(COLUMNS, 1):
            cell = ws.cell(1, c, title)
            cell.font = Font(name=FONT, bold=True, color="FFFFFF")
            cell.fill = HEAD_FILL
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(c)].width = width
        for r, row in enumerate(rows, 2):
            values = [f"{prefix}-{r - 1:03d}", *row, "Belum", ""]
            for c, v in enumerate(values, 1):
                cell = ws.cell(r, c, v)
                cell.font = Font(name=FONT, size=10)
                cell.alignment = Alignment(vertical="top", wrap_text=True)
                cell.border = BORDER
                if c >= 11:
                    cell.fill = INPUT_FILL
        last = len(rows) + 1
        dv = DataValidation(type="list", formula1=f'"{",".join(STATUSES)}"', allow_blank=False)
        ws.add_data_validation(dv)
        dv.add(f"K2:K{last}")
        for status, color in (("Lulus", "D1FAE5"), ("Gagal", "FEE2E2"), ("Blocked", "FEF3C7")):
            ws.conditional_formatting.add(f"K2:K{last}", FormulaRule(formula=[f'$K2="{status}"'], fill=PatternFill("solid", fgColor=color)))
        ws.freeze_panes = "C2"
        ws.auto_filter.ref = f"A1:L{last}"
        ws.row_dimensions[1].height = 22

    s = summary
    s["A1"] = "SprintHub - Skenario Uji Fungsional"
    s["A1"].font = Font(name=FONT, bold=True, size=16)
    notes = [
        "Cakupan: semua fitur SprintHub yang sedang live (lihat Help > Release notes di aplikasi).",
        "Cara pakai: isi kolom Status (Belum/Lulus/Gagal/Blocked) dan Catatan di tiap sheet modul. Hanya dua kolom kuning itu yang diisi.",
        "Contoh: Status = Gagal, Catatan = \"Toast tidak muncul; screenshot di tiket #123\".",
        "Akun uji yang perlu disiapkan: 1 Owner, 1 Admin, 1 Manager, 1 Member, 1 Guest (anggota 1 project saja).",
        "Data uji: 2 project (satu dengan status kustom), 1 sprint aktif, task dengan berbagai due date, tag, dan assignee.",
        "Cron (spawn-recurring, due-reminders) bisa dipicu manual: ops/run-cron.sh <job> di server.",
    ]
    for i, n in enumerate(notes, 3):
        s.cell(i, 1, n).font = Font(name=FONT, size=10)
    head = len(notes) + 4
    for c, title in enumerate(["Modul", "Jumlah", "Lulus", "Gagal", "Blocked", "Belum", "% Lulus"], 1):
        cell = s.cell(head, c, title)
        cell.font = Font(name=FONT, bold=True, color="FFFFFF")
        cell.fill = HEAD_FILL
    for i, (_, name, rows) in enumerate(MODULES, head + 1):
        ref = f"'{name}'!K2:K{len(rows) + 1}"
        s.cell(i, 1, name)
        s.cell(i, 2, f"=COUNTA({ref})")
        for c, status in ((3, "Lulus"), (4, "Gagal"), (5, "Blocked"), (6, "Belum")):
            s.cell(i, c, f'=COUNTIF({ref},"{status}")')
        s.cell(i, 7, f"=IF(B{i}=0,0,C{i}/B{i})").number_format = "0%"
    total = head + len(MODULES) + 1
    s.cell(total, 1, "Total").font = Font(name=FONT, bold=True)
    for c in range(2, 7):
        col = get_column_letter(c)
        s.cell(total, c, f"=SUM({col}{head + 1}:{col}{total - 1})").font = Font(name=FONT, bold=True)
    s.cell(total, 7, f"=IF(B{total}=0,0,C{total}/B{total})").number_format = "0%"
    for row in s.iter_rows(min_row=head + 1, max_row=total):
        for cell in row:
            if cell.font.name != FONT:
                cell.font = Font(name=FONT, size=10, bold=cell.font.bold)
            cell.border = BORDER
    s.column_dimensions["A"].width = 34
    for c in "BCDEFG":
        s.column_dimensions[c].width = 11
    wb.calculation.fullCalcOnLoad = True
    wb.save(target)
    return sum(len(m[2]) for m in MODULES)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "SprintHub-Test-Scenarios.xlsx"
    print(out, build(out), "scenarios")
