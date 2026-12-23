// =========================================================
// NP-LearnLab — บท (chapter) และหัวข้อย่อย (ใช้ร่วมหน้าจัดการหลักสูตรและหน้าเรียน)
//
//   courses/{id}.chapters            = [{ id, title }]  ลำดับในอาร์เรย์ = ลำดับบท
//   courses/{id}/lessons/{x}.chapterId = id ของบท (ไม่มี/ว่าง = ยังไม่จัดบท แสดงไว้บนสุด)
//   lessons.order                    = ลำดับรวมทั้งหลักสูตร (1, 2, 3, ...)
// =========================================================

function chapterIndexOf(lesson, chapters) {
  return chapters.findIndex(c => c.id === lesson.chapterId); // -1 = ยังไม่จัดบท
}

// เรียง: ตามลำดับบทก่อน แล้วตาม order (กรณี order ซ้ำ ใช้เวลาที่สร้างตัดสิน)
function arrangeLessons(lessons, chapters) {
  chapters = chapters || [];
  const time = l => l.createdAt && l.createdAt.toMillis ? l.createdAt.toMillis() : 0;
  return lessons.slice().sort((a, b) =>
    chapterIndexOf(a, chapters) - chapterIndexOf(b, chapters) ||
    (a.order || 0) - (b.order || 0) ||
    time(a) - time(b) ||
    String(a.id).localeCompare(String(b.id)));
}

// เลขกำกับของแต่ละรายการ (lessons ต้องผ่าน arrangeLessons แล้ว)
// ในบท = "1.1", "1.2" ... / ยังไม่จัดบท หรือหลักสูตรไม่มีบท = "1", "2" ...
function lessonNumbers(lessons, chapters) {
  const count = {};
  return lessons.map(l => {
    const ci = chapterIndexOf(l, chapters || []);
    count[ci] = (count[ci] || 0) + 1;
    return ci < 0 ? String(count[ci]) : (ci + 1) + "." + count[ci];
  });
}
