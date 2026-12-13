// Starting content for new docs. Bodies are tiptap HTML; headings are in Bahasa Indonesia.
const todo = (text) => `<li data-type="taskItem" data-checked="false"><p>${text}</p></li>`;

export const DOC_TEMPLATES = [
  { key: "blank", label: "Blank", title: () => "Untitled", body: "" },
  {
    key: "meeting", label: "Meeting notes",
    title: () => `Meeting notes ${new Date().toLocaleDateString("en-CA")}`,
    body: [
      "<h2>Info</h2><ul><li><p>Tanggal: </p></li><li><p>Peserta: </p></li><li><p>Fasilitator: </p></li></ul>",
      "<h2>Agenda</h2><ol><li><p></p></li></ol>",
      "<h2>Catatan diskusi</h2><p></p>",
      "<h2>Keputusan</h2><ul><li><p></p></li></ul>",
      `<h2>Action items</h2><ul data-type="taskList">${todo("Tugas — PIC — tenggat")}</ul>`,
    ].join(""),
  },
  {
    key: "spec", label: "Spesifikasi",
    title: () => "Spesifikasi: ",
    body: [
      "<h2>Latar belakang</h2><p></p>",
      "<h2>Tujuan</h2><ul><li><p></p></li></ul>",
      "<h2>Ruang lingkup</h2><p><strong>Termasuk:</strong></p><ul><li><p></p></li></ul><p><strong>Tidak termasuk:</strong></p><ul><li><p></p></li></ul>",
      "<h2>Kebutuhan fungsional</h2><ol><li><p></p></li></ol>",
      "<h2>Kebutuhan non-fungsional</h2><ul><li><p>Keamanan: </p></li><li><p>Performa: </p></li></ul>",
      "<h2>Alur dan desain</h2><p></p>",
      `<h2>Kriteria penerimaan</h2><ul data-type="taskList">${todo("")}</ul>`,
      "<h2>Pertanyaan terbuka</h2><ul><li><p></p></li></ul>",
    ].join(""),
  },
  {
    key: "sop", label: "SOP",
    title: () => "SOP: ",
    body: [
      "<h2>Tujuan</h2><p></p>",
      "<h2>Ruang lingkup</h2><p></p>",
      "<h2>Penanggung jawab</h2><ul><li><p></p></li></ul>",
      "<h2>Definisi</h2><ul><li><p></p></li></ul>",
      "<h2>Prosedur</h2><ol><li><p></p></li></ol>",
      "<h2>Catatan dan pengecualian</h2><p></p>",
      "<h2>Riwayat revisi</h2><ul><li><p>v1 — tanggal — perubahan</p></li></ul>",
    ].join(""),
  },
];
