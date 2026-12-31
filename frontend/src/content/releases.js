// Release notes shown on the Help page, newest first. Add a new entry at the top for each
// release; the "New" badge in the menu shows until the user has seen RELEASES[0].
export const RELEASES = [
  {
    version: "1.37", date: "2026-12-31", title: "Remind juga mengirim email",
    items: [
      ["improved", "Team Activity: tombol \"Remind\" kini juga mengirim email, sehingga pengingat tetap sampai walau orangnya sedang tidak membuka SprintHub. Tetap paling banyak sekali per jam."],
    ],
  },
  {
    version: "1.36", date: "2026-12-31", title: "Timer yang lupa dihentikan",
    items: [
      ["new", "Setelah timer berjalan 2 jam, muncul pertanyaan di header: masih mengerjakan task ini? Pilih \"Still working\", \"Stop now\", atau \"I stopped earlier…\" untuk menyimpan waktu hanya sampai jam Anda benar-benar berhenti."],
      ["new", "Timer yang mencapai 6 jam berhenti otomatis dan 6 jam tersimpan. Anda mendapat notifikasi, dan waktunya bertanda \"Check time\" di panel task dan Timesheet sampai Anda memeriksanya."],
      ["new", "Team Activity: Owner, Admin, dan Manager bisa klik \"Remind\" pada timer yang berjalan lebih dari 2 jam untuk mengingatkan orangnya."],
      ["improved", "Team Activity: \"Idle > 2h\" menjadi \"Running > 2h\", karena timer yang lama belum tentu idle. Warnanya kuning setelah 2 jam dan merah setelah 5 jam."],
    ],
  },
  {
    version: "1.35", date: "2026-12-31", title: "Konfirmasi sebelum menghentikan timer orang lain",
    items: [
      ["new", "Menandai task Done saat orang lain masih menjalankan timer di task itu kini meminta konfirmasi dan menyebutkan namanya. Pilih Cancel untuk membiarkan status dan timernya. Pada bulk edit, konfirmasinya muncul sekali untuk semua task terpilih."],
    ],
  },
  {
    version: "1.34", date: "2026-12-31", title: "Timer berhenti otomatis saat task selesai",
    items: [
      ["fixed", "Mengubah status task menjadi Done kini menghentikan timer yang berjalan di task itu dan menyimpan waktunya, dari List, Board, panel, bulk edit, maupun GitHub/GitLab."],
      ["new", "Bila orang lain menyelesaikan task yang sedang Anda kerjakan, timer Anda berhenti, waktunya tersimpan, dan Anda mendapat notifikasi."],
      ["improved", "Memulai timer di task yang sudah Done membukanya lagi ke In Progress (status aktif pertama project)."],
    ],
  },
  {
    version: "1.33", date: "2026-12-31", title: "List lebih rapi dan lega, kolom Time / Estimate, dan sidebar yang bisa diatur",
    items: [
      ["new", "Lebar sidebar bisa diatur: geser tepi kanannya. Tombol di kiri kotak Search menciutkan sidebar menjadi ikon saja. Lebarnya diingat di browser Anda."],
      ["new", "List: kolom Time / Estimate di kiri Due menampilkan waktu tercatat dan estimasi, misalnya \"2h / 4h\", dan merah bila sudah lewat estimasi. Klik estimasinya, ketik misalnya \"4\", \"1.5\", atau \"1h 30m\", lalu Enter. Bisa juga diisi di baris \"+ Add task\"."],
      ["new", "List: pilih kolom yang tampil lewat tombol di ujung kanan judul tabel. Pilihannya diingat di browser Anda."],
      ["improved", "List: tiap status kini menjadi kartu terpisah yang bisa dilipat. Section Done awalnya terlipat; klik judulnya untuk membuka."],
      ["improved", "List: tombol Rename, Start timer, Open, dan Delete muncul saat kursor di atas baris, sehingga ruang untuk judul lebih luas. Di layar sentuh tombolnya selalu tampil."],
      ["improved", "List: judul yang panjang kini rapi di samping checkbox, maksimal dua baris. Arahkan kursor ke judul untuk membaca lengkapnya."],
    ],
  },
  {
    version: "1.32", date: "2026-12-31", title: "Pindah timer cepat dari header",
    items: [
      ["new", "Klik timer di header untuk melihat task In Progress milik Anda, lalu pilih satu untuk memindahkan timernya. Waktu task sebelumnya otomatis tersimpan. Bila belum ada timer, klik \"No active timer\" untuk memulai."],
    ],
  },
  {
    version: "1.31", date: "2026-12-31", title: "Workload capacity menghitung sisa beban minggu ini",
    items: [
      ["improved", "Team Activity: Workload capacity kini menghitung sisa beban minggu ini, yaitu Estimate dikurangi waktu tercatat. Yang dihitung hanya task yang sedang aktif, jatuh tempo sampai hari Minggu, atau sudah lewat due date."],
      ["new", "Team Activity menampilkan jumlah task minggu ini yang belum punya Estimate, supaya 0% tidak dikira sedang kosong."],
      ["fixed", "Persentase Workload capacity tidak lagi berhenti di 100%. Beban 52 jam kini tampil sebagai 130%."],
    ],
  },
  {
    version: "1.30", date: "2026-12-31", title: "Timer berjalan di Timesheet, dan grafik Activity trend baru",
    items: [
      ["improved", "Timesheet kini juga menampilkan timer yang masih berjalan, dengan tanda \"Running\". Waktunya sampai saat ini ikut dihitung dan diperbarui setiap menit."],
      ["improved", "Dashboard dan Analytics: \"Productivity trend\" menjadi \"Activity trend\", dengan dua grafik batang: Tasks completed dan Hours logged. Masing-masing punya skala sendiri, dan waktu ditampilkan dalam jam."],
      ["improved", "Analytics: untuk periode lebih dari 31 hari, Activity trend dijumlahkan per minggu (mulai Senin)."],
      ["fixed", "Dashboard, Analytics, Leaderboard, dan burndown sprint kini memakai tanggal WIB. Sebelumnya, task yang selesai sebelum pukul 07.00 WIB masuk ke hari sebelumnya."],
    ],
  },
  {
    version: "1.29", date: "2026-12-31", title: "Timer otomatis memindahkan task ke In Progress",
    items: [
      ["fixed", "Memulai timer di task yang belum dimulai (To Do) kini otomatis memindahkannya ke In Progress, atau status aktif pertama di project itu. Task yang sudah aktif atau Done tidak berubah."],
    ],
  },
  {
    version: "1.28", date: "2026-12-31", title: "Perbaikan timer dan Team Activity",
    items: [
      ["fixed", "Klik ▶ berkali-kali dengan cepat tidak lagi menjalankan beberapa timer sekaligus. Sebelumnya, sisa timer itu tetap tampil di Team Activity walau sudah dihentikan."],
      ["fixed", "Team Activity: durasi timer yang berjalan tidak lagi bertambah lebih cepat dari waktu sebenarnya."],
      ["fixed", "Team Activity: angka Today dan Week mengikuti tanggal WIB, termasuk antara pukul 00.00 dan 07.00."],
      ["improved", "Klik ▶ di List selalu menampilkan pesan \"Timer started\", supaya timer yang tidak sengaja dimulai langsung ketahuan."],
    ],
  },
  {
    version: "1.27", date: "2026-12-30", title: "Satu task di beberapa project, dan halaman All Users",
    items: [
      ["new", "Satu task bisa masuk beberapa project. Pilih project tambahan di \"Also in\" pada panel task, atau \"Also in projects\" saat membuat task. Project utama tetap menentukan status, custom field, sprint, dan nomor task."],
      ["new", "Task tampil di filter, grup, dan laporan setiap project-nya. Anggota salah satu project bisa membuka dan mengubahnya sesuai role."],
      ["new", "Superadmin punya menu All Users: melihat semua akun yang terdaftar (termasuk yang baru login dengan Google), memasukkannya ke workspace, serta menonaktifkan atau mengaktifkan akun."],
      ["improved", "Tag di baris List kini hanya ditampilkan. Ubah tag lewat panel detail task."],
      ["improved", "Menghapus project tidak lagi menghapus task yang juga ada di project lain; task itu pindah ke project tersebut."],
    ],
  },
  {
    version: "1.26", date: "2026-12-29", title: "Pilih project dan atribut lain langsung di List",
    items: [
      ["new", "List: pindahkan task ke project lain langsung dari barisnya. Klik nilai di kolom Project, lalu pilih project baru. Tidak perlu membuka detail task."],
      ["improved", "\"+ Add task\" di List kini berupa baris dengan kolom yang sama seperti task lain: isi judul dan pilih Project, Status, Priority, Assignee, dan Due sebelum menyimpan dengan Enter atau tombol Save."],
      ["improved", "Pilihan di baris \"+ Add task\" dipertahankan untuk task berikutnya. Esc atau tombol ✕ untuk menutup."],
      ["improved", "List: urutan section kini Done, lalu status aktif (In Progress, In Review), lalu To Do."],
      ["fixed", "Tombol akun di kiri bawah sidebar selalu terlihat, tidak perlu scroll ke bawah halaman lagi."],
    ],
  },
  {
    version: "1.25", date: "2026-12-29", title: "Login Google langsung ke SprintHub",
    items: [
      ["fixed", "\"Continue with Google\" kini langsung memakai login Google milik SprintHub, tidak lagi melewati emergentagent.com. Akun dan workspace Anda tetap sama."],
      ["improved", "Jika login Google gagal atau dibatalkan, halaman login menampilkan pesan error."],
    ],
  },
  {
    version: "1.24", date: "2026-12-29", title: "Assignee selalu bisa membuka task-nya",
    items: [
      ["fixed", "Orang yang di-assign ke task di project yang belum diikutinya mendapat notifikasi, tetapi task-nya tidak bisa dibuka. Sekarang, bila Owner, Admin, atau Manager meng-assign orang itu, ia otomatis menjadi anggota project tersebut."],
      ["improved", "Member hanya bisa meng-assign orang yang sudah menjadi anggota project. Bila belum, muncul pesan untuk meminta Manager menambahkannya."],
      ["fixed", "Notifikasi dan pengingat due date hanya dikirim ke orang yang bisa membuka task-nya."],
      ["improved", "Jika perubahan task ditolak, pesan error kini menyebutkan alasannya."],
    ],
  },
  {
    version: "1.23", date: "2026-12-29", title: "Edit task langsung di List",
    items: [
      ["new", "Status, priority, assignee, due date, dan tag bisa diubah langsung di baris task pada tampilan List: klik nilainya, lalu pilih yang baru. Tidak perlu membuka detail task."],
      ["new", "Ganti judul di tempat: arahkan kursor ke baris, klik ikon pensil di samping judul, ketik, lalu Enter. Esc untuk batal."],
      ["improved", "Perubahan di baris langsung terlihat tanpa menunggu daftar dimuat ulang. Klik judul tetap membuka detail task."],
      ["improved", "Ikon pensil di kolom Actions diganti ikon mata \"Open task\"."],
      ["improved", "List: section Done tampil paling atas, dan judul setiap section memakai warna statusnya. Status baru di Workflow otomatis mendapat warna yang belum dipakai."],
      ["improved", "Nomor task (misalnya WEB-12) tidak lagi tampil di baris List agar judul lebih lega. Nomor tetap ada di panel task, kartu Board, dan pencarian."],
    ],
  },
  {
    version: "1.22", date: "2026-12-22", title: "Kelola member dan reset password",
    items: [
      ["new", "Members: menu ⋯ di setiap baris (Owner/Admin) berisi \"Remove from workspace\". Orang itu keluar dari semua project workspace ini, dilepas dari task-nya, dan timer yang berjalan disimpan. Riwayat waktu, komentar, dan aktivitas tetap ada."],
      ["new", "Untuk member berstatus Invited: \"Resend invite\" mengirim ulang undangan dengan link baru (berlaku 7 hari; link lama tidak berlaku), dan \"Cancel invite\" membatalkannya."],
      ["new", "\"Send password reset\" (Owner/Admin) mengirim link ganti password ke email member."],
      ["new", "Halaman login punya \"Forgot password?\". Link reset berlaku 1 jam dan sekali pakai. Setelah password diganti, semua sesi lama otomatis keluar."],
    ],
  },
  {
    version: "1.21", date: "2026-12-14", title: "Docs menjadi repository dokumen",
    items: [
      ["new", "Folder di Docs: klik \"New folder\" untuk mengelompokkan halaman dan file. Folder bisa berada di Workspace atau project, dan bisa bersarang."],
      ["new", "Upload file langsung ke Docs: klik Upload, atau seret file ke grup di sidebar atau ke dalam folder. PDF, Word, Excel, gambar, dan file lain sampai 25 MB per file. Gambar dan PDF bisa dilihat langsung."],
      ["new", "Tab \"All files\" menampilkan semua file yang bisa Anda akses: yang diupload ke Docs, lampiran halaman doc, dan lampiran task (dengan link ke task-nya). Bisa dicari dan difilter per lokasi, jenis, dan sumber."],
      ["new", "Akses \"Only selected people\": folder, halaman, atau file bisa dibatasi hanya untuk orang tertentu. Batasan folder berlaku untuk semua isinya. Pembuat item, Owner, dan Admin selalu bisa melihat."],
      ["improved", "Tombol \"New doc\" kini bernama \"New page\"."],
    ],
  },
  {
    version: "1.20", date: "2026-12-14", title: "Lampiran di Docs",
    items: [
      ["new", "Setiap halaman doc punya bagian Attachments: klik Upload atau seret file ke sana untuk melampirkan PDF, Word, Excel, gambar, dan file lain (maksimal 25 MB per file)."],
      ["new", "Gambar tampil dengan pratinjau; PDF dan gambar terbuka di tab baru, file lain terunduh."],
      ["new", "Akses mengikuti dokumen: guest yang bisa membaca dokumen bisa membuka lampirannya, tetapi tidak bisa mengunggah. Lampiran hanya bisa dihapus oleh pengunggah, Owner, atau Admin."],
    ],
  },
  {
    version: "1.19", date: "2026-12-14", title: "Validasi jadwal dependency",
    items: [
      ["new", "Panel task menampilkan peringatan merah bila task mulai sebelum task yang ditunggunya (Waiting on) jatuh tempo. Mulai di hari yang sama dengan due date-nya diperbolehkan."],
      ["new", "Tombol \"Shift dates\" memindahkan start date ke due date task yang ditunggu, dengan durasi task tetap."],
      ["improved", "List menandai task yang jadwalnya bentrok dengan ikon peringatan merah; di bagian Blocking tampil keterangan \"starts before this is due\"."],
      ["improved", "Panah dependency di Gantt berwarna merah dengan aturan yang sama; task atau dependency yang sudah selesai tidak dianggap bentrok."],
    ],
  },
  {
    version: "1.18", date: "2026-12-13", title: "Subtask di bawah parent-nya",
    items: [
      ["improved", "List: subtask tampil menjorok di bawah parent task-nya, apa pun statusnya. Klik ▾/▸ di samping parent untuk melipat atau membuka subtask."],
      ["improved", "Board: subtask tidak lagi menjadi kartu sendiri. Klik label \"x/y subtasks\" di kartu parent untuk melihat subtask-nya, lalu klik subtask untuk membuka panelnya."],
      ["improved", "Jika parent tersembunyi oleh filter, subtask tetap tampil sendiri dengan keterangan \"↳ nama parent\"."],
    ],
  },
  {
    version: "1.17", date: "2026-12-13", title: "Leaderboard pencapaian",
    items: [
      ["new", "Menu Leaderboard: peringkat anggota berdasarkan poin dari task selesai, ketepatan waktu, dan jam tercatat dalam periode yang dipilih."],
      ["new", "Badge otomatis per periode: On time, Finisher, Consistent, dan High priority."],
      ["new", "Filter periode dan project; rincian poin tampil per orang dan cara hitungnya dijelaskan di halaman."],
    ],
  },
  {
    version: "1.16", date: "2026-12-13", title: "Perbaikan Workspace settings",
    items: [
      ["fixed", "Dialog Workspace settings tidak lagi melebar saat integrasi GitHub & GitLab aktif; URL webhook dipotong rapi dan tombol Save changes terlihat utuh."],
    ],
  },
  {
    version: "1.15", date: "2026-12-13", title: "Import dari halaman Tasks",
    items: [
      ["improved", "Tombol Import juga ada di halaman Tasks (Owner, Admin, Manager). Jika filter project aktif, project itu langsung terpilih sebagai tujuan."],
    ],
  },
  {
    version: "1.14", date: "2026-12-13", title: "Import task dari Excel, Jira, ClickUp, dan Trello",
    items: [
      ["new", "Tombol Import tasks di halaman Projects: impor task dari file Excel/CSV, export CSV Jira, export CSV ClickUp, atau export JSON Trello."],
      ["new", "Kolom dikenali otomatis dan bisa diubah; status dari file dipetakan ke status project sebelum diimpor."],
      ["new", "Preview 20 baris pertama beserta baris yang dilewati dan peringatan (mis. anggota tidak ditemukan) sebelum import."],
      ["new", "Import ke project yang ada atau langsung ke project baru. Subtask, label, checklist Trello, dan tanggal ikut diimpor."],
      ["new", "Template Excel untuk import bisa diunduh dari dialog import."],
    ],
  },
  {
    version: "1.13", date: "2026-12-13", title: "Nomor task dan integrasi GitHub/GitLab",
    items: [
      ["new", "Setiap task punya nomor per project, misalnya WEB-12. Task lama diberi nomor otomatis sesuai urutan dibuat."],
      ["new", "Cari task dengan nomornya di Ctrl+K atau kotak Search tasks; link /tasks?key=WEB-12 membuka task itu."],
      ["new", "Integrasi GitHub dan GitLab: commit, branch, dan pull/merge request yang menyebut WEB-12 tampil di bagian Development pada panel task."],
      ["new", "Otomatis: pull/merge request dibuka memindahkan task To Do ke In Progress; \"Fixes WEB-12\" yang di-merge menandai task selesai."],
      ["improved", "Task yang dipindah ke project lain mendapat nomor baru, dan nomor lamanya tetap bisa dipakai."],
    ],
  },
  {
    version: "1.12", date: "2026-12-13", title: "Docs / wiki",
    items: [
      ["new", "Menu Docs: halaman dokumen per project dan untuk seluruh workspace, bisa bertingkat."],
      ["new", "Template Meeting notes, Spesifikasi, dan SOP."],
      ["new", "Riwayat versi dengan tombol Restore, dan peringatan bila dokumen diubah orang lain bersamaan."],
      ["new", "Tautkan dokumen ke task; dokumen tertaut tampil di panel task."],
      ["new", "Guest hanya bisa membaca dokumen yang ditandai \"Visible to guests\"."],
      ["improved", "Dokumen bisa dicari lewat Ctrl+K dan tercatat di Activity Log."],
    ],
  },
  {
    version: "1.11", date: "2026-12-13", title: "Download test skenario",
    items: [
      ["new", "Tombol \"Download test skenario (.xlsx)\" di Help untuk semua role kecuali guest. File selalu sesuai versi yang sedang live."],
      ["improved", "Release notes, panduan, dan test skenario kini wajib diperbarui di setiap rilis fitur atau perbaikan."],
    ],
  },
  {
    version: "1.10", date: "2026-12-13", title: "Panduan dan catatan rilis di aplikasi",
    items: [
      ["new", "Menu Help: panduan setiap menu dan fitur, lengkap dengan pencarian."],
      ["new", "Release notes di dalam aplikasi. Badge \"New\" muncul saat ada versi baru."],
      ["new", "Shortcut G lalu H membuka Help; \"What's new\" ada di menu user."],
    ],
  },
  {
    version: "1.9", date: "2026-12-13", title: "Saved views, shortcut keyboard, dan dark mode",
    items: [
      ["new", "Saved views di Tasks: simpan layout, grouping, filter, dan pencarian. Bisa pribadi atau dibagikan ke workspace."],
      ["new", "Bintangi satu view agar terbuka otomatis saat membuka Tasks."],
      ["new", "Shortcut keyboard: C (task baru), G lalu M/I/D/T/B, J/K dan E di panel task, ? untuk daftar shortcut."],
      ["new", "Dark mode: pilih Light, Dark, atau System di menu user."],
    ],
  },
  {
    version: "1.8", date: "2026-12-13", title: "Inbox, pengingat deadline, drag & drop Calendar, edit massal",
    items: [
      ["new", "Halaman Inbox dengan tab All, Unread, Mentions, Assigned to me, dan Deadlines."],
      ["new", "Pengingat deadline setiap hari jam 07:00 WIB untuk task yang jatuh tempo hari ini, besok, atau baru terlambat."],
      ["new", "Calendar: geser task ke hari lain untuk mengubah due date."],
      ["new", "Edit massal di List: centang beberapa task, lalu ubah status, priority, sprint, assignee, due date, atau hapus."],
      ["fixed", "Calendar tidak lagi menampilkan task bergeser satu hari di zona WIB."],
    ],
  },
  {
    version: "1.7", date: "2026-12-13", title: "My Work, pencarian Ctrl+K, quick add",
    items: [
      ["new", "My Work: task milik Anda dikelompokkan Overdue, Today, This week, Later, dan No due date, plus komentar yang ditugaskan ke Anda."],
      ["new", "Pencarian global Ctrl+K / ⌘K untuk task, project, sprint, orang, dan halaman."],
      ["new", "Quick add: \"+ Add task\" di setiap section List dan kolom Board."],
    ],
  },
  {
    version: "1.6", date: "2026-12-13", title: "Timesheet, laporan project, Activity Log",
    items: [
      ["new", "Activity Log workspace: siapa mengubah apa dan kapan, tetap tersimpan meski task dihapus."],
      ["new", "Pilih beberapa assignee saat membuat task."],
      ["new", "Halaman Timesheet: catatan waktu per orang per hari."],
      ["new", "Laporan per project di Analytics: timesheet, assignee, sprint, dan task terlambat. Bisa diekspor ke CSV dan PDF."],
      ["improved", "Menu Analytics disembunyikan untuk guest."],
      ["fixed", "Waktu tidak hilang saat berpindah timer; catatan waktu bisa diedit, dihapus, dan diisi mundur."],
    ],
  },
  {
    version: "1.5", date: "2026-12-12", title: "Panel detail task dan fitur kolaborasi",
    items: [
      ["new", "Panel detail task lengkap: subtask, checklist, dan riwayat aktivitas per task."],
      ["new", "Banyak assignee, watcher, notifikasi, tag, dan aksi task (duplikat, template)."],
      ["new", "Dependency antar task, komentar dengan @mention dan balasan, deskripsi rich text."],
      ["new", "Status dan field kustom per project, serta sprint points."],
      ["new", "Lampiran file hingga 25 MB per file, disimpan di server."],
      ["new", "Group by tag dan filter beberapa tag dengan mode Any/All."],
      ["new", "Task berulang (harian, mingguan, bulanan) yang dibuat otomatis."],
      ["improved", "Backup harian untuk lampiran."],
    ],
  },
  {
    version: "1.4", date: "2026-12-11", title: "Role, akses guest, dan tampilan responsif",
    items: [
      ["new", "Role Owner, Admin, Manager, Member, dan Guest / Client."],
      ["new", "Task bisa diklik dan dibuka langsung lewat link."],
      ["improved", "Tampilan menyesuaikan layar HP dan tablet."],
      ["improved", "Branding baru SprintHub."],
    ],
  },
  {
    version: "1.3", date: "2026-10-08", title: "Undangan lewat email",
    items: [["new", "Undang anggota baru lewat email; mereka bergabung dari link undangan."]],
  },
  {
    version: "1.2", date: "2026-09-07", title: "Kelola sprint dan dropdown yang bisa dicari",
    items: [
      ["new", "Edit dan hapus sprint, opsi sprint otomatis."],
      ["improved", "Dropdown bisa dicari; tooltip di Dashboard dan statistik tim."],
      ["improved", "Deployment dengan Docker."],
    ],
  },
  {
    version: "1.1", date: "2026-08-31", title: "Filter, profil, dan ekspor laporan",
    items: [
      ["new", "Filter task, status project, dan status sprint."],
      ["new", "Edit workspace dan profil pengguna."],
      ["new", "Filter periode Analytics dan ekspor laporan ke CSV dan PDF."],
      ["new", "Group by project di daftar task."],
      ["new", "Anggota project dan visibilitas task."],
    ],
  },
  {
    version: "1.0", date: "2026-08-28", title: "Rilis pertama SprintHub",
    items: [
      ["new", "Project, sprint, dan task."],
      ["new", "Tampilan List, Board, Gantt, Calendar, dan Workload."],
      ["new", "Time tracking dengan timer per task."],
      ["new", "Dashboard dan Team Activity."],
    ],
  },
];

export const LATEST_VERSION = RELEASES[0].version;
export const RELEASE_SEEN_KEY = "release_seen";
