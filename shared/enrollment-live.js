// =========================================================
// NP-LearnLab — ติดตามหลักสูตรที่ผู้เรียนสมัครไว้แบบเรียลไทม์ (ใช้ร่วมหลายหน้า)
//
// ใช้งาน:
//   const stop = watchMyEnrollments(uid, items => { ... }, err => { ... });
//   stop();  // เลิกติดตาม (ไม่จำเป็นต้องเรียกเองตอนปิดหน้า)
//
// ทุกครั้งที่ข้อมูลเปลี่ยน onChange จะถูกเรียกด้วยรายการล่าสุด ได้แก่
//   - ผู้เรียนสมัคร/ถูกลบการสมัคร (เช่นหลักสูตรถูกลบ)
//   - ผู้สอน/เจ้าหน้าที่แก้ชื่อ รูปปก คำอธิบาย หรือเพิ่ม/ลบ/แก้เนื้อหา
//   - ผู้เรียนเรียนบทเรียนเพิ่ม
//
// แต่ละรายการ = ข้อมูล enrollment เดิม + ฟิลด์ที่คำนวณจากหลักสูตรปัจจุบัน:
//   courseTitle    ชื่อหลักสูตรล่าสุด (ไม่ใช่ชื่อที่คัดลอกไว้ตอนสมัคร)
//   course         เอกสารหลักสูตรล่าสุด (มี coverUrl, description ฯลฯ)
//   coverUrl       รูปปกล่าสุด
//   totalLessons   จำนวนบทเรียนปัจจุบัน
//   doneLessons    จำนวนบทที่เรียนแล้ว (นับเฉพาะบทที่ยังมีอยู่)
//   progress       ความคืบหน้า % คำนวณจากเนื้อหาปัจจุบัน (ถ้าเรียนจบแล้วจะเป็น 100 เสมอ)
//   isDone         เรียนจบแล้วหรือไม่ (สถานะ completed ที่เคยได้รับจะคงอยู่)
//   newLessons     จำนวนบทใหม่ที่เพิ่มมาหลังเรียนจบ (ใช้แสดงป้าย "มีบทเรียนใหม่")
//
// รายการของหลักสูตรที่ถูกลบแล้ว (ไม่มีเอกสาร courses/{id}) จะไม่ถูกส่งออกมา
// =========================================================

function watchMyEnrollments(uid, onChange, onError) {
  let enrollDocs = [];
  let gotEnroll = false;
  let stopped = false;
  const courses = {}; // courseId -> { exists, data, lessonIds, failed, unsubs[] }

  function ensureCourse(cid) {
    if (courses[cid]) return;
    const st = courses[cid] = { exists: null, data: null, lessonIds: null, failed: false, unsubs: [] };
    const cref = db.collection("courses").doc(cid);
    const fail = err => { console.error(err); st.failed = true; emit(); };
    st.unsubs.push(cref.onSnapshot(s => {
      st.exists = s.exists;
      st.data = s.exists ? s.data() : null;
      emit();
    }, fail));
    st.unsubs.push(cref.collection("lessons").onSnapshot(s => {
      st.lessonIds = s.docs.map(d => d.id);
      emit();
    }, fail));
  }

  function isReady(st) {
    return st.failed || (st.exists !== null && st.lessonIds !== null);
  }

  function emit() {
    if (stopped || !gotEnroll) return;
    // รอให้ทุกหลักสูตรโหลดครบก่อน กันรายการกระพริบ/โผล่ชั่วคราว
    const needed = enrollDocs.filter(e => e.courseId);
    if (!needed.every(e => courses[e.courseId] && isReady(courses[e.courseId]))) return;

    const items = [];
    enrollDocs.forEach(e => {
      const st = e.courseId ? courses[e.courseId] : null;
      if (st && !st.failed && st.exists === false) return; // หลักสูตรถูกลบแล้ว → ซ่อน

      const course = st && st.data ? { id: e.courseId, ...st.data } : null;
      const lessonIds = st && st.lessonIds && !st.failed ? st.lessonIds : null;
      const completedIds = Array.isArray(e.completedLessonIds) ? e.completedLessonIds : [];
      const isDone = e.status === "completed";
      const total = lessonIds ? lessonIds.length : 0;
      const doneValid = lessonIds ? completedIds.filter(id => lessonIds.includes(id)).length : completedIds.length;
      const progress = isDone ? 100 : (total ? Math.round(doneValid / total * 100) : (e.progress || 0));

      items.push({
        ...e,
        courseTitle: (course && course.title) || e.courseTitle || "",
        course,
        coverUrl: (course && course.coverUrl) || "",
        totalLessons: total,
        doneLessons: doneValid,
        progress,
        isDone,
        newLessons: isDone ? Math.max(0, total - doneValid) : 0
      });
    });
    onChange(items);
  }

  const unsubEnroll = db.collection("enrollments").where("uid", "==", uid).onSnapshot(snap => {
    enrollDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    gotEnroll = true;

    const need = new Set(enrollDocs.map(e => e.courseId).filter(Boolean));
    need.forEach(ensureCourse);
    // เลิกติดตามหลักสูตรที่ไม่ได้สมัครแล้ว
    Object.keys(courses).forEach(cid => {
      if (!need.has(cid)) {
        courses[cid].unsubs.forEach(u => u());
        delete courses[cid];
      }
    });
    emit();
  }, err => {
    console.error(err);
    if (onError) onError(err);
  });

  const stop = () => {
    stopped = true;
    unsubEnroll();
    Object.keys(courses).forEach(cid => courses[cid].unsubs.forEach(u => u()));
  };
  window.addEventListener("pagehide", stop);
  return stop;
}
