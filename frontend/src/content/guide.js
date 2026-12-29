// User guide shown on the Help page, one section per menu or feature.
// roles: who sees the section (all roles when left out). path: "Open page" link.
const STAFF = ["owner", "admin", "manager", "member"];
const LEADS = ["owner", "admin", "manager"];

export const GUIDE = [
  {
    id: "mulai", title: "Mulai cepat", path: "/dashboard",
    intro: "SprintHub mengatur pekerjaan tim dalam workspace. Di dalam workspace ada project, sprint, dan task.",
    steps: [
      "Masuk dengan \"Continue with Google\" atau dengan email dan password di halaman login.",
      "Pilih atau buat workspace dari nama workspace di pojok kiri atas.",
      "Buat project di menu Projects, lalu tambahkan anggotanya.",
      "Buat sprint di menu Sprints bila tim bekerja per sprint.",
      "Buat task di menu Tasks dengan tombol \"New task\" atau tekan C.",
      "Pantau pekerjaan Anda sendiri di My Work, dan notifikasi di Inbox.",
    ],
    tips: [
      "Login Google memakai akun SprintHub dengan alamat email yang sama. Bila belum ada, akun dan workspace baru dibuat otomatis.",
      "Tekan Ctrl+K (⌘K di Mac) untuk mencari apa saja.",
      "Tekan ? untuk melihat semua shortcut keyboard.",
      "Tim QA bisa mengunduh dokumen test skenario dari tombol \"Download test skenario (.xlsx)\" di halaman Help (bukan untuk guest).",
    ],
  },
  {
    id: "my-work", title: "My Work", path: "/my-work", roles: STAFF,
    intro: "Daftar task terbuka yang ditugaskan ke Anda, diurutkan berdasarkan due date lalu priority.",
    steps: [
      "Buka menu My Work, atau tekan G lalu M.",
      "Task dikelompokkan: Overdue, Today, This week, Later, dan No due date.",
      "Klik task untuk membuka panel detailnya.",
      "Bagian \"Comments assigned to you\" berisi komentar yang ditugaskan ke Anda dan belum di-resolve.",
    ],
  },
  {
    id: "inbox", title: "Inbox dan notifikasi", path: "/inbox",
    intro: "Semua notifikasi Anda: komentar, @mention, penugasan, perubahan task yang Anda ikuti, dan pengingat deadline.",
    steps: [
      "Ikon lonceng di kanan atas menampilkan notifikasi terbaru dan jumlah yang belum dibaca.",
      "Klik \"View all in Inbox\" atau tekan G lalu I untuk membuka Inbox.",
      "Pilih tab: All, Unread, Mentions, Assigned to me, atau Deadlines.",
      "Klik notifikasi untuk membuka task-nya. Notifikasi itu otomatis ditandai sudah dibaca.",
      "Gunakan \"Mark read\" per item atau \"Mark all as read\".",
    ],
    tips: [
      "Pengingat deadline dikirim setiap hari jam 07:00 WIB untuk task yang jatuh tempo hari ini, besok, atau yang baru terlambat sejak kemarin.",
      "Pengingat dikirim ke assignee. Task tanpa assignee mengirim pengingat ke pembuatnya.",
      "Anda menerima notifikasi untuk task yang Anda tangani atau ikuti (watch). Klik ikon mata di panel task untuk mengikuti.",
    ],
  },
  {
    id: "dashboard", title: "Dashboard", path: "/dashboard",
    intro: "Ringkasan workspace: total task, task selesai, completion rate, jam tercatat, tren produktivitas, dan sebaran status.",
    steps: [
      "Buka menu Dashboard, atau tekan G lalu D.",
      "Arahkan kursor ke angka untuk melihat penjelasannya.",
    ],
  },
  {
    id: "tasks-views", title: "Tasks: tampilan", path: "/tasks",
    intro: "Menu Tasks menampilkan task dalam lima tampilan.",
    steps: [
      "List: tabel task per status, dengan warna tiap status dengan urutan section Done, status aktif (In Progress, In Review), lalu To Do. Pilih \"Group by project\" atau \"Group by tag\" untuk mengelompokkan. Subtask tampil menjorok di bawah parent-nya; klik ▾/▸ untuk melipat atau membukanya.",
      "Board: kolom per status. Geser kartu ke kolom lain untuk mengubah status. Klik label \"x/y subtasks\" di kartu untuk melihat subtask-nya.",
      "Gantt: garis waktu dari start date sampai due date, dengan panah dependency. Panah merah berarti task mulai sebelum task yang ditunggunya jatuh tempo.",
      "Calendar: task pada due date-nya. Geser task ke hari lain untuk mengubah due date; start date ikut bergeser.",
      "Workload: beban kerja per orang.",
    ],
    tips: ["G lalu T membuka List, G lalu B membuka Board."],
  },
  {
    id: "tasks-filter", title: "Tasks: filter dan saved views", path: "/tasks",
    intro: "Persempit daftar task dan simpan kombinasi filter yang sering dipakai.",
    steps: [
      "Gunakan filter project, status, sprint, tag, assignee, dan kotak \"Search tasks…\".",
      "Pilih beberapa tag, lalu pilih \"Any tag\" (punya salah satu) atau \"All tags\" (punya semuanya).",
      "Klik tombol \"Views\" lalu \"Save current view…\". Beri nama, dan centang \"Share with everyone in this workspace\" bila ingin dibagikan.",
      "Buka view tersimpan dari menu \"Views\". Pilih \"Update …\" untuk menyimpan filter terbaru ke view itu.",
      "Klik ⭐ di samping view agar view itu terbuka otomatis saat membuka Tasks di browser ini.",
    ],
    tips: [
      "Hanya pembuat view yang bisa mengubah atau menghapusnya.",
      "Guest hanya bisa menyimpan view pribadi.",
    ],
  },
  {
    id: "tasks-create", title: "Tasks: membuat dan mengubah banyak task", path: "/tasks", roles: STAFF,
    intro: "Buat task dengan cepat dan ubah banyak task sekaligus.",
    steps: [
      "\"New task\" atau tombol C membuka form lengkap: judul, deskripsi, project, sprint, beberapa assignee, priority, tanggal, tag, dan pengulangan.",
      "Quick add: klik \"+ Add task\" di bawah section List atau kolom Board, ketik judul, tekan Enter. Ulangi untuk task berikutnya; Esc untuk berhenti.",
      "Di List, baris \"+ Add task\" juga bisa langsung diisi Project, Status, Priority, Assignee, dan Due. Simpan dengan Enter di kolom judul atau tombol Save; pilihannya dipakai lagi untuk task berikutnya.",
      "Nilai awal task dari quick add mengikuti status section tersebut serta filter project, assignee, sprint, dan tag yang aktif.",
      "Edit di baris: di List, klik Project, Status, Priority, Assignee, Due, atau tag pada baris task untuk mengubahnya langsung. Pilihan assignee dan tag tersimpan saat menunya ditutup.",
      "Pindah project di List: klik kolom Project (tampil di layar lebar, kecuali saat \"Group by project\"). Subtask ikut pindah, sprint dan custom field dikosongkan, dan status disesuaikan bila tidak ada di project baru. Subtask tidak bisa dipindah sendiri; pindahkan parent-nya.",
      "Ganti judul di List: arahkan kursor ke baris, klik ikon pensil (Rename) di samping judul, ketik judul baru, lalu Enter. Esc untuk batal. Klik judulnya untuk membuka detail task.",
      "Edit massal: di List, centang task (atau centang section untuk memilih semua di status itu). Bar di bawah layar muncul.",
      "Dari bar itu, ubah Status, Priority, Sprint, tambah atau hapus assignee, set due date, atau Delete.",
    ],
    tips: [
      "Edit massal maksimal 200 task sekali jalan.",
      "Task yang tidak bisa diubah (misalnya status tidak ada di project-nya, atau sprint milik project lain) dilewati dan disebutkan di notifikasi.",
    ],
  },
  {
    id: "task-detail", title: "Panel detail task", path: "/tasks",
    intro: "Klik judul task untuk membuka panel detail di sisi kanan. Link panel bisa dibagikan.",
    steps: [
      "Ubah judul, status, assignee, priority, tipe, tag, project, sprint, tanggal, estimasi, dan sprint points langsung di panel. Perubahan tersimpan otomatis.",
      "Tambahkan subtask dan checklist untuk memecah pekerjaan.",
      "Tambahkan dependency (\"waiting on\" / \"blocking\"). Task yang masih menunggu ditandai ikon gembok.",
      "Jika start date task lebih awal dari due date task yang ditunggunya, muncul peringatan merah di bawah Dates (dan ikon merah di List). Klik \"Shift dates\" untuk memindahkan jadwal ke setelahnya; durasi task tetap. Mulai di hari yang sama dengan due date-nya diperbolehkan.",
      "Tulis komentar. Ketik @ untuk menyebut anggota; balas komentar; tugaskan komentar ke seseorang dan tandai resolved bila selesai.",
      "Unggah lampiran (maksimal 25 MB per file).",
      "Lihat riwayat perubahan di bagian Activity.",
      "Menu ⋯ berisi aksi lain: Copy link, Duplicate, Save as template, dan Delete task. Ikon panah melebar membuka task di halaman penuh.",
    ],
    tips: [
      "J / K membuka task berikutnya / sebelumnya, E langsung mengedit judul.",
      "Pilih Repeat (Daily, Weekly, Monthly) saat membuat task agar task berikutnya dibuat otomatis setiap tengah malam WIB.",
    ],
  },
  {
    id: "time", title: "Time tracking dan Timesheet", path: "/timesheet", roles: STAFF,
    intro: "Catat waktu kerja per task dan lihat rekapnya.",
    steps: [
      "Klik ▶ pada task (di List atau panel) untuk memulai timer. Timer berjalan terlihat di header.",
      "Klik ■ di header untuk berhenti. Memulai timer di task lain otomatis menyimpan timer sebelumnya.",
      "Di panel task, tambahkan waktu manual, termasuk untuk tanggal yang sudah lewat (mis. \"1h 30m\").",
      "Edit atau hapus catatan waktu milik Anda dari panel task.",
      "Menu Timesheet menampilkan jam per orang per hari dalam rentang tanggal yang dipilih.",
    ],
  },
  {
    id: "docs", title: "Docs", path: "/docs",
    intro: "Repository dokumen tim: halaman wiki (catatan meeting, spesifikasi, SOP), folder, dan file (PDF, Word, Excel, gambar, dan lain-lain). Setiap item milik satu project atau seluruh workspace.",
    steps: [
      "Buka menu Docs, atau klik \"Docs\" di kartu project. Sidebar menampilkan Workspace dan setiap project, berisi folder, halaman, dan file.",
      "Klik \"New page\", pilih template (Blank, Meeting notes, Spesifikasi, SOP), lokasi, dan folder atau halaman induk bila perlu. Isi tersimpan otomatis saat Anda klik di luar editor.",
      "Klik \"New folder\" untuk membuat folder. Buka folder untuk melihat isinya, upload file ke dalamnya, atau klik \"New page here\".",
      "Klik Upload, atau seret file ke grup di sidebar atau ke area upload di dalam folder (maksimal 25 MB per file). Klik file untuk melihat gambar atau PDF langsung; file lain bisa diunduh dengan Download.",
      "Ubah Location atau \"Parent folder or page\" untuk memindahkan item. Isi folder dan sub-halaman ikut pindah.",
      "Atur Access: pilih \"Only selected people\" lalu pilih orangnya agar hanya mereka yang bisa melihat item itu. Batasan pada folder berlaku untuk semua isinya; ikon gembok menandai item yang dibatasi.",
      "Buka tab \"All files\" untuk melihat semua file yang bisa Anda akses: yang diupload ke Docs, lampiran halaman doc, dan lampiran task. Cari nama file atau filter per lokasi, jenis, dan sumber; klik sumber untuk membuka task atau halamannya.",
      "Di halaman wiki: tautkan task lewat \"Link a task…\", lampirkan file di bagian Attachments, dan klik History untuk melihat 50 versi terakhir serta Restore.",
      "Aktifkan \"Visible to guests of this project\" agar guest/klien project itu bisa membaca halaman, folder, atau file tersebut.",
    ],
    tips: [
      "Item di Workspace terlihat oleh semua anggota kecuali guest. Item di project terlihat oleh anggota project.",
      "Item dengan akses \"Only selected people\" tetap terlihat oleh pembuatnya, Owner, dan Admin. Orang yang menyimpan pengaturan akses otomatis ikut dalam daftar.",
      "File hanya bisa dihapus oleh pengunggahnya, Owner, atau Admin. Menghapus lampiran task dari tab All files juga menghapusnya dari task.",
      "Jika orang lain mengubah halaman yang sama, Anda diberi pilihan Reload (ambil versi mereka) atau Overwrite.",
      "Menghapus folder atau halaman memindahkan isinya naik satu tingkat. Lampiran halaman yang dihapus ikut terhapus.",
      "Kuota penyimpanan file workspace dipakai bersama oleh file Docs dan lampiran task.",
    ],
  },
  {
    id: "git", title: "Nomor task dan GitHub/GitLab", roles: STAFF,
    intro: "Setiap task punya nomor unik per project, misalnya WEB-12 (key project + urutan). Nomor ini menyambungkan task dengan kode di GitHub atau GitLab.",
    steps: [
      "Nomor task tampil di kartu Board dan header panel task. Cari dengan nomornya di Ctrl+K atau kotak Search tasks.",
      "Owner/Admin: buka nama workspace › Workspace settings › GitHub & GitLab, aktifkan, lalu klik \"Make a secret\" dan salin secret-nya (hanya tampil sekali).",
      "GitHub: Settings repo › Webhooks › Add webhook. Payload URL = URL GitHub dari pengaturan, content type application/json, Secret = secret tadi, event Pushes dan Pull requests.",
      "GitLab: Settings project › Webhooks. URL = URL GitLab, Secret token = secret tadi, trigger Push events dan Merge request events.",
      "Sebut nomor task di pesan commit, nama branch (mis. feature/WEB-12-login), atau judul/deskripsi pull/merge request.",
      "Commit, branch, dan pull/merge request itu tampil di bagian Development pada panel task.",
    ],
    tips: [
      "Pull/merge request yang dibuka memindahkan task dari To Do ke status aktif pertama (bisa dimatikan).",
      "Tulis \"Fixes WEB-12\", \"Closes WEB-12\", atau \"Resolves WEB-12\": saat di-merge atau di-push ke branch utama, task ditandai selesai (bisa dimatikan).",
      "Perubahan otomatis tercatat di riwayat task atas nama GitHub atau GitLab.",
      "Task yang dipindah ke project lain mendapat nomor baru; nomor lamanya tetap dikenali.",
    ],
  },
  {
    id: "projects", title: "Projects", path: "/projects",
    intro: "Project mengelompokkan task, anggota, status, dan field kustom.",
    steps: [
      "Owner, Admin, dan Manager membuat project dengan nama dan key singkat (mis. WEB).",
      "Atur status project: Planning, Active, On Hold, atau Archived.",
      "Tambahkan anggota project. Manager, Member, dan Guest hanya melihat project tempat mereka ditambahkan.",
      "Bila Owner, Admin, atau Manager meng-assign task atau komentar ke orang di luar project, orang itu otomatis menjadi anggota project dan bisa melihat seluruh isinya. Member hanya bisa meng-assign anggota project.",
      "Atur workflow: status kustom (minimal satu status \"done\") dan field kustom per project.",
      "Import tasks (Owner, Admin, Manager), dari halaman Projects atau tombol Import di halaman Tasks: pilih sumber (Excel/CSV, Jira, ClickUp, Trello), pilih file, lalu pilih project tujuan atau \"+ New project\".",
      "Periksa pemetaan kolom dan status, lihat preview dan peringatan, lalu klik Import. Unduh laporan .csv jika ada baris yang dilewati.",
    ],
    tips: [
      "Maksimal 2.000 baris dan 10 MB per file. Baris tanpa judul atau dengan tanggal yang tidak terbaca dilewati.",
      "Assignee dicocokkan dengan email atau nama anggota workspace; yang tidak cocok dibiarkan tanpa assignee.",
      "Sprint dicocokkan dengan nama sprint yang sudah ada di project; yang tidak ada masuk Backlog.",
      "Kolom Parent (judul atau key task induk di file yang sama) membuat subtask.",
      "Trello: kartu yang diarsipkan dan list yang diarsipkan tidak diimpor; nama list menjadi status, label menjadi tag, checklist ikut.",
      "Isi deskripsi diimpor sebagai teks biasa. Komentar dan lampiran tidak diimpor.",
    ],
  },
  {
    id: "sprints", title: "Sprints", path: "/sprints",
    intro: "Sprint adalah periode kerja dalam satu project.",
    steps: [
      "Buat sprint dengan nama, project, tanggal mulai, dan tanggal selesai.",
      "Ubah status sprint (Planned, Active, Completed), edit, atau hapus.",
      "Buka burndown untuk melihat sisa pekerjaan per hari, dalam task atau sprint points.",
      "Task dari sprint yang dihapus kembali ke backlog dengan label \"from <nama sprint>\".",
    ],
  },
  {
    id: "team", title: "Team Activity dan Activity Log", path: "/activity", roles: LEADS,
    intro: "Pantau aktivitas tim di seluruh workspace.",
    steps: [
      "Team Activity: ringkasan task dan jam per anggota.",
      "Activity Log: semua perubahan task (siapa, apa, kapan), termasuk catatan waktu dan task yang sudah dihapus.",
      "Gunakan filter orang dan project untuk mempersempit log.",
    ],
  },
  {
    id: "members", title: "Members dan role", path: "/members", roles: STAFF,
    intro: "Setiap orang punya satu role per workspace.",
    steps: [
      "Owner: kontrol penuh, termasuk mengatur Owner lain.",
      "Admin: mengelola anggota, pengaturan, dan semua project.",
      "Manager: membuat project dan sprint, melihat aktivitas tim.",
      "Member: mengerjakan task di project tempat ia ditambahkan.",
      "Guest / Client: hanya melihat dan berkomentar di project-nya; tidak bisa mengubah task.",
      "Owner dan Admin mengundang anggota lewat email dan mengubah role dari halaman Members.",
      "Klik ⋯ di baris anggota untuk: Resend invite atau Cancel invite (anggota berstatus Invited), Send password reset, atau Remove from workspace.",
    ],
    tips: [
      "Admin tidak bisa mengubah, me-reset, atau menghapus Owner. Owner terakhir tidak bisa dihapus, dan Anda tidak bisa menghapus diri sendiri.",
      "Anggota yang dihapus keluar dari semua project workspace ini dan dilepas dari task-nya. Waktu tercatat, komentar, dan aktivitasnya tetap ada; akunnya dan workspace lain tidak terpengaruh.",
      "Resend invite membuat link baru yang berlaku 7 hari; link lama tidak bisa dipakai lagi.",
      "Lupa password? Klik \"Forgot password?\" di halaman login. Link reset dikirim ke email, berlaku 1 jam, dan hanya sekali pakai. Setelah password diganti, semua sesi lain keluar otomatis.",
    ],
  },
  {
    id: "analytics", title: "Analytics dan laporan", path: "/analytics", roles: STAFF,
    intro: "Statistik workspace per periode, dan laporan per project.",
    steps: [
      "Pilih periode: Last 7 days, Last 30 days, This month, Last month, This year, atau Custom range.",
      "Pilih project untuk laporan lengkap: timesheet, beban per assignee, sprint, dan task terlambat.",
      "Ekspor laporan ke CSV atau PDF.",
    ],
  },
  {
    id: "leaderboard", title: "Leaderboard", path: "/leaderboard", roles: STAFF,
    intro: "Peringkat anggota berdasarkan poin pencapaian dalam periode yang dipilih. Guest tidak bisa membuka menu ini dan tidak ikut diperingkat.",
    steps: [
      "Buka menu Leaderboard, lalu pilih periode (Last 7 days, Last 30 days, This month, Last month, This year, atau Custom range) dan project bila perlu.",
      "Tiga teratas tampil di bagian atas; tabel menampilkan semua anggota dengan poin, task selesai, persentase tepat waktu, jam tercatat, dan badge. Baris Anda ditandai \"(you)\".",
      "Angka kecil di bawah poin adalah rinciannya: poin task + bonus tepat waktu + poin jam.",
    ],
    tips: [
      "Poin task per assignee untuk setiap task yang selesai dalam periode: Low 1, Medium 2, High 3, Urgent 5.",
      "Bonus +1 bila task selesai pada atau sebelum due date-nya.",
      "+1 poin untuk setiap jam penuh waktu yang dicatat dalam periode.",
      "Badge: On time (minimal 5 task selesai dengan due date, 90% atau lebih tepat waktu), Finisher (minimal 10 task selesai), Consistent (mencatat waktu di minimal 5 hari berbeda), High priority (minimal 3 task High/Urgent selesai).",
      "Hanya task di project yang bisa Anda lihat yang dihitung, sama seperti Analytics.",
    ],
  },
  {
    id: "search", title: "Pencarian dan shortcut keyboard",
    intro: "Kerjakan semuanya lebih cepat tanpa mouse.",
    steps: [
      "Ctrl+K / ⌘K, atau kotak Search di header, mencari task, project, sprint, orang, dan halaman.",
      "Pilih project, sprint, atau orang untuk membuka Tasks dengan filter tersebut.",
    ],
    shortcuts: true,
  },
  {
    id: "tampilan", title: "Dark mode dan profil", path: "/profile",
    intro: "Atur tampilan dan data diri Anda.",
    steps: [
      "Klik nama Anda di kiri bawah, lalu pilih Light, Dark, atau System.",
      "Pilih Profile untuk mengubah nama dan foto.",
      "Pilih \"What's new\" untuk membaca catatan rilis terbaru.",
    ],
  },
];
