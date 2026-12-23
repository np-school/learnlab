let editUser = null;
let editCourseId = null;
let lessons = [];          // แคชรายการเนื้อหาของหลักสูตรนี้ เรียงตามบทแล้วตาม order
let chapters = [];         // แคชรายการบท [{ id, title }] จาก courses/{id}.chapters
let editingLessonId = null; // null = กำลังเพิ่มใหม่, มีค่า = กำลังแก้ไขรายการเดิม
let lessonType = "content"; // 'content' (ข้อความ+เอกสารแนบในบทเดียวกัน) | 'video' | 'quiz' — ประเภทที่โมดัลกำลังเปิดอยู่
                             // (ค่าเก่า 'text' / 'document' ยังอ่าน/แก้ไขได้ แต่บันทึกใหม่จะรวมเป็น 'content' เสมอ)
let pendingAttachments = []; // ไฟล์เอกสาร/รูปภาพที่อัปโหลดขึ้น Drive แล้ว รอบันทึกเข้ารายการ (แนบได้หลายไฟล์)
let savedEditorRange = null; // ตำแหน่งเคอร์เซอร์ในกล่องเนื้อหาข้อความ ก่อนเปิด file picker เลือกรูป
let videoMode = "link";      // 'link' (YouTube/Vimeo) | 'upload' (ไฟล์วิดีโอขึ้น Drive)
let pendingDriveVideoFile = null; // ผลลัพธ์ไฟล์วิดีโอที่อัปโหลดขึ้น Drive แล้ว รอบันทึกเข้ารายการ
let existingCoverUrl = null;  // coverUrl เดิมที่โหลดมาจาก Firestore (ถ้ามี)
let pendingCoverFile = null;  // ไฟล์รูปปกใหม่ที่ผู้ใช้เพิ่งเลือก รออัปโหลดตอนกดบันทึก
let coverRemoved = false;     // ผู้ใช้กดลบรูปปกเดิม (ยังไม่ได้กดบันทึก)
let quizQuestions = [];      // แคชคำถามแบบทดสอบที่กำลังแก้ไขอยู่ในโมดัล
                              // แต่ละข้อ: { text, image?: {url, name}, options: [string,...], correct: index }
let quizImageTargetIndex = null;   // index คำถามที่กำลังจะแนบ/เปลี่ยนรูปอยู่ (รอเลือกไฟล์)
let quizImageUploadingIndex = null; // index คำถามที่กำลังอัปโหลดรูปอยู่ (แสดงสถานะโหลด ไม่ persist)

// ตั้งค่า/สถานะส่วนเกียรติบัตร — ต้องประกาศไว้ต้นไฟล์ เพราะ guardPage อาจเรียก callback ทันที
const CERT_IMAGES = {
  bg:    { title: "พื้นหลังเกียรติบัตร", icon: "image",    sm: false, hint: "A4 แนวนอน (เช่น 1754×1240 px) ไม่เกิน 5MB" },
  logo:  { title: "โลโก้หน่วยงาน",       icon: "badge",    sm: true,  hint: "PNG/JPG พื้นโปร่งใสหรือขาว ไม่เกิน 5MB" },
  sign1: { title: "รูปลายเซ็น",          icon: "pen-line", sm: true,  hint: "เซ็นบนพื้นขาว ระบบจะทำให้พื้นขาวกลืนไปกับกระดาษ" },
  sign2: { title: "รูปลายเซ็น",          icon: "pen-line", sm: true,  hint: "เซ็นบนพื้นขาว ระบบจะทำให้พื้นขาวกลืนไปกับกระดาษ" }
};
const certImg = {}; // key -> { url, file, removed }
let certUploadersReady = false;


let editProfile = null;
let staffMode = false; // true = เจ้าหน้าที่กำลังแก้ไขหลักสูตรของคนอื่น

guardPage([["instructor", "staff"]], (user, profile) => {
  editUser = user;
  editProfile = profile;

  const params = new URLSearchParams(window.location.search);
  editCourseId = params.get("id");
  const isInstructor = (profile.roles || []).includes("instructor");
  // การสร้างหลักสูตรใหม่ยังเป็นของผู้สร้างหลักสูตรเท่านั้น
  if (!editCourseId && !isInstructor) { window.location.href = "admin-courses.html"; return; }
  if (isInstructor) renderShell("instructor", "course-manage.html", profile);
  else applyStaffMode();
  if (editCourseId) {
    document.getElementById("pageTitle").textContent = "แก้ไขหลักสูตร";
    loadCourseBasics();
    unlockContentSection();
    loadLessons();
  }
  lucide.createIcons();
});

// ---------------------------------------------------------
// แท็บย่อย: ข้อมูลหลักสูตร / เนื้อหาหลักสูตร
// ---------------------------------------------------------
function switchCourseTab(name) {
  const map = { info: "Info", content: "Content", cert: "Cert" };
  Object.keys(map).forEach(k => {
    document.getElementById("tabPanel" + map[k]).classList.toggle("active", k === name);
    document.getElementById("tabBtn" + map[k]).classList.toggle("active", k === name);
  });
}

// ปุ่มเลือกสถานะแบบร่าง/เผยแพร่ — sync ค่ากับ input ซ่อน #cStatus ที่ saveCourse() อ่านค่าอยู่
function setCourseStatus(value) {
  document.getElementById("cStatus").value = value;
  document.getElementById("statusBtnDraft").classList.toggle("active", value === "draft");
  document.getElementById("statusBtnPublished").classList.toggle("active", value === "published");
}

// ---------------------------------------------------------
// ขั้นที่ 1: ข้อมูลพื้นฐานหลักสูตร
// ---------------------------------------------------------
function loadCourseBasics() {
  db.collection("courses").doc(editCourseId).get().then(snap => {
    if (!snap.exists) { showToast("ไม่พบหลักสูตรนี้", "error"); return; }
    const c = snap.data();
    const roles = editProfile.roles || [];
    const isOwner = c.ownerUid === editUser.uid && roles.includes("instructor");
    if (!isOwner) {
      if (!roles.includes("staff")) {
        showToast("คุณไม่มีสิทธิ์แก้ไขหลักสูตรนี้", "error");
        setTimeout(() => { window.location.href = "instructor-courses.html"; }, 1200);
        return;
      }
      applyStaffMode();
    }
    document.getElementById("cCode").value = c.code || "";
    document.getElementById("cTitle").value = c.title || "";
    document.getElementById("cDesc").value = c.description || "";
    document.getElementById("cCategory").value = c.category || "";
    setCourseStatus(c.status || "draft");
    existingCoverUrl = c.coverUrl || null;
    pendingCoverFile = null;
    coverRemoved = false;
    renderCoverPreview();
  });
}

// ---------------------------------------------------------
// ปกหลักสูตร — อัปโหลดตรงขึ้น Firebase Storage (course-covers/{courseId}/...)
// เลือกไฟล์ไว้ก่อน แสดงตัวอย่างทันที แต่จะอัปโหลดจริงตอนกด "บันทึกข้อมูลหลักสูตร"
// ---------------------------------------------------------
function handleCoverFileChosen(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) { showToast("กรุณาเลือกไฟล์รูปภาพเท่านั้น", "error"); return; }
  if (file.size > 5 * 1024 * 1024) { showToast("ขนาดรูปต้องไม่เกิน 5MB", "error"); return; }
  pendingCoverFile = file;
  coverRemoved = false;
  renderCoverPreview();
}

function removeCoverImage() {
  pendingCoverFile = null;
  coverRemoved = true;
  document.getElementById("coverFileInput").value = "";
  renderCoverPreview();
}

function renderCoverPreview() {
  const box = document.getElementById("coverPreviewBox");
  const removeBtn = document.getElementById("coverRemoveBtn");
  if (pendingCoverFile) {
    const url = URL.createObjectURL(pendingCoverFile);
    box.innerHTML = `<img src="${url}" alt="">`;
    removeBtn.style.display = "inline-flex";
  } else if (existingCoverUrl && !coverRemoved) {
    box.innerHTML = `<img src="${existingCoverUrl}" alt="" onerror="this.parentElement.innerHTML='<i data-lucide=\\'image-off\\' style=\\'width:26px;height:26px\\'></i>';if(window.lucide)lucide.createIcons();">`;
    removeBtn.style.display = "inline-flex";
  } else {
    box.innerHTML = `<i data-lucide="image" style="width:30px;height:30px"></i>`;
    removeBtn.style.display = "none";
  }
  lucide.createIcons();
}

function saveCourse() {
  const code = document.getElementById("cCode").value.trim();
  const title = document.getElementById("cTitle").value.trim();
  if (!code) { showToast("กรุณากรอกรหัสหลักสูตร", "error"); return; }
  if (!title) { showToast("กรุณากรอกชื่อหลักสูตร", "error"); return; }

  const data = {
    code,
    title,
    description: document.getElementById("cDesc").value.trim(),
    category: document.getElementById("cCategory").value.trim(),
    status: document.getElementById("cStatus").value,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };

  const isNew = !editCourseId;
  const ref = isNew ? db.collection("courses").doc() : db.collection("courses").doc(editCourseId);
  // กำหนดเจ้าของเฉพาะตอนสร้างใหม่ — การแก้ไขต้องไม่เปลี่ยนเจ้าของเดิม
  if (isNew) {
    data.ownerUid = editUser.uid;
    data.ownerName = editUser.displayName || editUser.email;
    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
  }
  const courseIdForCover = isNew ? ref.id : editCourseId;

  const saveBtn = document.querySelector('[onclick="saveCourse()"]');
  if (saveBtn) saveBtn.disabled = true;

  // บันทึกข้อมูลพื้นฐานก่อน เพื่อให้เอกสารหลักสูตรมีอยู่จริงแล้ว
  // (Cloud Function ต้องอ่านเอกสารนี้เพื่อหา/สร้างโฟลเดอร์ Drive ของหลักสูตรนี้ตอนอัปโหลดรูปปก)
  ref.set(data, { merge: true })
    .then(() => uploadPendingCoverIfAny(courseIdForCover))
    .then(driveFile => {
      if (driveFile) {
        if (!driveFile.imageUrl) {
          // อัปโหลดขึ้น Drive สำเร็จแต่ไม่ได้ลิงก์รูปกลับมา — มักเกิดจาก Google Drive API
          // ยังไม่เปิดใช้งาน หรือ Cloud Function ที่ deploy อยู่เป็นเวอร์ชันเก่ากว่าโค้ดฝั่งเว็บ
          // โยน error แทนที่จะเซฟ coverUrl เป็น undefined (Firestore ไม่ยอมรับค่านี้)
          throw new Error("อัปโหลดรูปปกขึ้น Google Drive สำเร็จ แต่ไม่ได้ลิงก์รูปกลับมา — ตรวจสอบว่าเปิดใช้งาน Google Drive API และ deploy Cloud Function เวอร์ชันล่าสุดแล้ว (firebase deploy --only functions,storage)");
        }
        return ref.set({ coverUrl: driveFile.imageUrl, coverDriveFileId: driveFile.id }, { merge: true });
      } else if (coverRemoved) {
        return ref.set({
          coverUrl: firebase.firestore.FieldValue.delete(),
          coverDriveFileId: firebase.firestore.FieldValue.delete()
        }, { merge: true });
      }
    })
    .then(() => {
      showToast("บันทึกข้อมูลหลักสูตรเรียบร้อย", "success");
      document.getElementById("finishBtn").style.display = "inline-flex";
  document.getElementById("deleteCourseBtn").style.display = "inline-flex";
      pendingCoverFile = null;
      coverRemoved = false;
      if (isNew) {
        // หลักสูตรใหม่ถูกสร้างแล้ว — ปลดล็อกส่วนเนื้อหาต่อได้เลยโดยไม่ต้องออกจากหน้า
        editCourseId = ref.id;
        history.replaceState(null, "", "course-manage.html?id=" + editCourseId);
        document.getElementById("pageTitle").textContent = "แก้ไขหลักสูตร";
        unlockContentSection();
        loadLessons();
        switchCourseTab("content");
      }
      loadCourseBasics(); // โหลดค่า coverUrl ล่าสุดกลับมาแสดง
    })
    .catch(err => showToast("บันทึกไม่สำเร็จ: " + err.message, "error"))
    .finally(() => { if (saveBtn) saveBtn.disabled = false; });
}

// อัปโหลดรูปปกที่เพิ่งเลือกไว้ (ถ้ามี) ขึ้น Google Drive โฟลเดอร์เดียวกับไฟล์เนื้อหาของหลักสูตรนี้
// ผ่าน pipeline เดียวกับ shared/drive-upload.js (kind="cover") แล้วคืน driveFile ที่มี imageUrl
// ถ้าไม่มีไฟล์ใหม่ คืน Promise<null> (ไม่แตะรูปปกเดิม)
function uploadPendingCoverIfAny(courseId) {
  if (!pendingCoverFile) return Promise.resolve(null);
  document.getElementById("coverProgressWrap").style.display = "block";
  document.getElementById("coverProgressFill").style.width = "0%";
  document.getElementById("coverProgressText").textContent = "กำลังอัปโหลดรูปปกขึ้น Google Drive...";

  return uploadFileToDrive(pendingCoverFile, courseId, pct => {
    document.getElementById("coverProgressFill").style.width = pct + "%";
    document.getElementById("coverProgressText").textContent = "กำลังอัปโหลด... " + pct + "%";
  }, "cover").then(driveFile => {
    document.getElementById("coverProgressWrap").style.display = "none";
    return driveFile;
  }).catch(err => {
    document.getElementById("coverProgressWrap").style.display = "none";
    throw new Error("อัปโหลดรูปปกไม่สำเร็จ: " + (err.message || err));
  });
}

function courseListUrl() {
  return staffMode ? "admin-courses.html" : "instructor-courses.html";
}

// สลับเมนูและปุ่มกลับให้เป็นมุมมองเจ้าหน้าที่
function applyStaffMode() {
  staffMode = true;
  renderShell("staff", "admin-courses.html", editProfile);
  document.querySelector(".navbar-subtitle").textContent = "เจ้าหน้าที่";
  document.getElementById("finishBtn").innerHTML =
    '<i data-lucide="check" style="width:15px;height:15px"></i>เสร็จสิ้น กลับไปหลักสูตรการอบรม';
  lucide.createIcons();
}

function finishEditing() {
  window.location.href = courseListUrl();
}

function unlockContentSection() {
  document.getElementById("contentLockedHint").style.display = "none";
  document.getElementById("contentBody").style.display = "block";
  document.getElementById("finishBtn").style.display = "inline-flex";
  document.getElementById("deleteCourseBtn").style.display = "inline-flex";
  const tabBtn = document.getElementById("tabBtnContent");
  tabBtn.disabled = false;
  tabBtn.removeAttribute("title");
  tabBtn.classList.add("done");
  const certBtn = document.getElementById("tabBtnCert");
  certBtn.disabled = false;
  certBtn.removeAttribute("title");
  document.getElementById("certLockedHint").style.display = "none";
  document.getElementById("certBody").style.display = "block";
  initCertUploaders();
  loadCertSettings();
}

// ---------------------------------------------------------
// ขั้นที่ 2: เนื้อหาหลักสูตร (courses/{id}/lessons/{lessonId})
// ---------------------------------------------------------
function lessonsRef() {
  return db.collection("courses").doc(editCourseId).collection("lessons");
}

function courseRef() {
  return db.collection("courses").doc(editCourseId);
}

function loadLessons() {
  initLessonDrag();
  Promise.all([courseRef().get(), lessonsRef().orderBy("order", "asc").get()]).then(([course, snap]) => {
    chapters = (course.exists && course.data().chapters) || [];
    lessons = arrangeLessons(snap.docs.map(d => ({ id: d.id, ...d.data() })), chapters);
    renderLessons();
  }).catch(err => showToast("โหลดเนื้อหาไม่สำเร็จ: " + err.message, "error"));
}

function stripHtml(html) {
  const d = document.createElement("div");
  d.innerHTML = html || "";
  return d.textContent || "";
}
function escapeHtml(s) {
  return (s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderLessons() {
  const box = document.getElementById("lessonList");
  if (!lessons.length && !chapters.length) {
    box.innerHTML = `<div class="empty-state">
        <i data-lucide="layers" style="width:30px;height:30px;color:var(--text3)"></i>
        <div style="margin-top:8px;">ยังไม่มีเนื้อหา — เริ่มเพิ่มบท หรือเพิ่มเนื้อหาด้านล่าง</div>
      </div>`;
    lucide.createIcons();
    return;
  }
  const numbers = lessonNumbers(lessons, chapters);
  const rows = lessons.map((l, i) => {
    const isContent = l.type === "content" || l.type === "text" || l.type === "document";
    const isQuiz = l.type === "quiz";
    const isVideo = l.type === "video";

    // จำนวนไฟล์แนบ: รองรับทั้งรูปแบบใหม่ (attachments[]) และรูปแบบเก่า (document เดี่ยว)
    const attachments = l.attachments || (l.type === "document" && l.fileName
      ? [{ name: l.fileName, mimeType: l.fileMimeType, url: l.fileUrl }] : []);
    const hasText = !!stripHtml(l.content).trim();
    const icon = isQuiz ? "help-circle" : isVideo ? "video"
      : (hasText && attachments.length) ? "layers"
      : attachments.length ? "paperclip"
      : "align-left";

    let metaTxt;
    if (isQuiz) {
      metaTxt = `${(l.questions || []).length} คำถาม · ผ่านที่ ${l.passScore != null ? l.passScore : 70}%`;
    } else if (isVideo) {
      metaTxt = l.videoMode === "upload" ? `วิดีโอ (ไฟล์: ${l.videoFileName || "-"})` : `วิดีโอ (ลิงก์: ${l.videoSourceUrl || l.videoUrl || "-"})`;
    } else {
      const parts = [];
      if (hasText) parts.push(stripHtml(l.content).trim().slice(0, 55));
      if (attachments.length) parts.push(`แนบ ${attachments.length} ไฟล์`);
      metaTxt = parts.length ? parts.join(" · ") : "ยังไม่มีเนื้อหา";
    }

    return `
    <div class="lesson-item" data-id="${l.id}">
      <button type="button" class="lesson-drag-handle" data-id="${l.id}" aria-label="ลากเพื่อจัดลำดับ" title="ลากเพื่อสลับลำดับ (หรือกดลูกศร ↑ ↓ บนคีย์บอร์ด)"><i data-lucide="grip-vertical" style="width:18px;height:18px"></i></button>
      <div class="lesson-num">${numbers[i]}</div>
      <div class="lesson-icon ${isContent ? "is-content" : l.type}"><i data-lucide="${icon}" style="width:16px;height:16px"></i></div>
      <div class="lesson-info">
        <div class="lesson-title">${escapeHtml(l.title || "(ไม่มีชื่อ)")}</div>
        <div class="lesson-meta">${escapeHtml(metaTxt)}</div>
      </div>
      <div class="lesson-actions">
        <button class="icon-btn" onclick="editLesson('${l.id}')" title="แก้ไข"><i data-lucide="pencil" style="width:15px;height:15px"></i></button>
        <button class="icon-btn danger" onclick="deleteLesson('${l.id}')" title="ลบ"><i data-lucide="trash-2" style="width:15px;height:15px"></i></button>
      </div>
    </div>`;
  });

  // วาดเป็นรายการแบนราบ: หัวบท แล้วตามด้วยหัวข้อในบทนั้น (ลากข้ามบทได้)
  const rowsOf = ci => rows.filter((_, i) => chapterIndexOf(lessons[i], chapters) === ci).join("");
  const loose = rowsOf(-1);
  let html = !chapters.length ? loose
    : loose ? `<div class="chapter-head is-loose" data-chapter=""><div class="chapter-title">ยังไม่จัดบท <span>ลากหัวข้อลงไปไว้ในบทได้</span></div></div>${loose}` : "";
  chapters.forEach((c, ci) => {
    const inside = rowsOf(ci);
    html += `
    <div class="chapter-head" data-chapter="${c.id}">
      <div class="chapter-title">บทที่ ${ci + 1}: ${escapeHtml(c.title)}</div>
      <div class="lesson-actions">
        <button class="icon-btn" onclick="moveChapter('${c.id}',-1)" title="เลื่อนบทขึ้น" ${ci === 0 ? "disabled" : ""}><i data-lucide="chevron-up" style="width:15px;height:15px"></i></button>
        <button class="icon-btn" onclick="moveChapter('${c.id}',1)" title="เลื่อนบทลง" ${ci === chapters.length - 1 ? "disabled" : ""}><i data-lucide="chevron-down" style="width:15px;height:15px"></i></button>
        <button class="icon-btn" onclick="openLessonModal('content','${c.id}')" title="เพิ่มเนื้อหาในบทนี้"><i data-lucide="plus" style="width:15px;height:15px"></i></button>
        <button class="icon-btn" onclick="renameChapter('${c.id}')" title="แก้ชื่อบท"><i data-lucide="pencil" style="width:15px;height:15px"></i></button>
        <button class="icon-btn danger" onclick="deleteChapter('${c.id}')" title="ลบบท"><i data-lucide="trash-2" style="width:15px;height:15px"></i></button>
      </div>
    </div>${inside || `<div class="chapter-empty">ยังไม่มีหัวข้อในบทนี้ — กด + หรือลากหัวข้อมาวาง</div>`}`;
  });
  box.innerHTML = html;
  lucide.createIcons();
  if (pendingFocusLessonId) {
    const h = box.querySelector(`.lesson-drag-handle[data-id="${pendingFocusLessonId}"]`);
    if (h) h.focus();
    pendingFocusLessonId = null;
  }
}

// เลื่อนทีละตำแหน่งด้วยคีย์บอร์ด — สุดขอบบทแล้วกดต่อ จะย้ายไปบทก่อนหน้า/ถัดไป
function moveLesson(index, dir) {
  const next = lessons.slice();
  const item = { ...next[index] };
  const other = next[index + dir];
  const ci = chapterIndexOf(item, chapters);
  if (other && chapterIndexOf(other, chapters) === ci) {
    next[index] = other;
    next[index + dir] = item;
  } else {
    const target = ci + dir;
    if (target < 0 || target >= chapters.length) return;
    item.chapterId = chapters[target].id;
    next[index] = item;
  }
  pendingFocusLessonId = item.id;
  commitLayout(next, chapters);
}

// บันทึกโครงสร้างใหม่ (ลำดับ + บท) ในครั้งเดียว
// ให้เลข order ใหม่เป็น 1, 2, 3, ... เสมอ จึงซ่อมข้อมูลเก่าที่เลขซ้ำกันไปในตัว
function commitLayout(nextLessons, nextChapters, message) {
  const before = Object.fromEntries(lessons.map(l => [l.id, l]));
  const ordered = arrangeLessons(nextLessons.map((l, i) => ({ ...l, order: i + 1 })), nextChapters);
  const batch = db.batch();
  let writes = 0;
  ordered.forEach((l, i) => {
    l.order = i + 1;
    const old = before[l.id];
    const patch = {};
    if (old.order !== l.order) patch.order = l.order;
    if ((old.chapterId || "") !== (l.chapterId || "")) patch.chapterId = l.chapterId || "";
    if (Object.keys(patch).length) { batch.update(lessonsRef().doc(l.id), patch); writes++; }
  });
  if (JSON.stringify(nextChapters) !== JSON.stringify(chapters)) {
    batch.set(courseRef(), {
      chapters: nextChapters,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    writes++;
  }
  // อัปเดตหน้าจอทันที แล้วค่อยบันทึก; ถ้าล้มเหลวให้โหลดของจริงกลับมา
  chapters = nextChapters;
  lessons = ordered;
  renderLessons();
  if (!writes) return;
  batch.commit()
    .then(() => showToast(message || "บันทึกลำดับใหม่แล้ว", "success"))
    .catch(err => { showToast("บันทึกไม่สำเร็จ: " + err.message, "error"); loadLessons(); });
}

// ---------------------------------------------------------
// บท (chapter)
// ---------------------------------------------------------
function askChapterTitle(current) {
  const t = prompt("ชื่อบท (ระบบใส่คำว่า \"บทที่ ...\" ให้เอง)", current || "");
  return t == null ? "" : t.trim();
}

function addChapter() {
  const title = askChapterTitle("");
  if (!title) return;
  const id = "ch_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  commitLayout(lessons, [...chapters, { id, title }], "เพิ่มบทแล้ว");
}

function renameChapter(id) {
  const c = chapters.find(x => x.id === id);
  if (!c) return;
  const title = askChapterTitle(c.title);
  if (!title || title === c.title) return;
  commitLayout(lessons, chapters.map(x => x.id === id ? { ...x, title } : x), "แก้ชื่อบทแล้ว");
}

function moveChapter(id, dir) {
  const i = chapters.findIndex(x => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= chapters.length) return;
  const next = chapters.slice();
  [next[i], next[j]] = [next[j], next[i]];
  // order ของหัวข้อจะถูกไล่ใหม่ตามลำดับบทใน commitLayout
  const sorted = arrangeLessons(lessons, next);
  commitLayout(sorted, next, "ย้ายบทแล้ว");
}

// ลบเฉพาะบท หัวข้อข้างในไม่ถูกลบ: ย้ายไปท้ายบทก่อนหน้า (บทแรกย้ายไปต้นบทถัดไป)
function deleteChapter(id) {
  const i = chapters.findIndex(x => x.id === id);
  if (i < 0) return;
  const target = chapters[i - 1] || chapters[i + 1];
  const inside = lessons.filter(l => l.chapterId === id).length;
  const where = target ? `ย้ายไปอยู่บท "${target.title}"` : "กลับไปเป็นหัวข้อที่ไม่จัดบท";
  if (!confirm(`ลบบท "${chapters[i].title}" หรือไม่?` + (inside ? `\nหัวข้อในบทนี้ ${inside} รายการจะไม่ถูกลบ แต่จะ${where}` : ""))) return;
  const moved = lessons.map(l => l.chapterId === id ? { ...l, chapterId: target ? target.id : "" } : l);
  commitLayout(moved, chapters.filter(x => x.id !== id), "ลบบทแล้ว");
}

// ---------------------------------------------------------
// ลากวางเพื่อจัดลำดับ (ใช้ Pointer Events: ใช้ได้ทั้งเมาส์ นิ้วบนมือถือ และปากกา)
// ลากที่ไอคอน ⋮⋮ ด้านซ้ายของแต่ละแถว แล้วปล่อยที่ตำแหน่งใหม่
// ---------------------------------------------------------
let pendingFocusLessonId = null;
let dragState = null;

function initLessonDrag() {
  const box = document.getElementById("lessonList");
  if (!box || box.dataset.dragReady) return;
  box.dataset.dragReady = "1";

  box.addEventListener("pointerdown", e => {
    const handle = e.target.closest(".lesson-drag-handle");
    if (!handle || (e.pointerType === "mouse" && e.button !== 0)) return;
    const item = handle.closest(".lesson-item");
    if (!item) return;
    e.preventDefault();
    box.setPointerCapture(e.pointerId); // จับที่ตัวกล่อง เพราะแถวที่ลากจะถูกย้ายตำแหน่งใน DOM
    dragState = {
      item, pointerId: e.pointerId, lastY: e.clientY,
      startOrder: layoutSignature(box)
    };
    item.classList.add("dragging");
    box.classList.add("is-dragging");
    document.body.classList.add("lesson-dragging");
    autoScrollLoop();
  });

  box.addEventListener("pointermove", e => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    dragState.lastY = e.clientY;
    updateDragPosition(box);
  });

  const finish = e => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const { item, startOrder } = dragState;
    dragState = null;
    item.classList.remove("dragging");
    box.classList.remove("is-dragging");
    document.body.classList.remove("lesson-dragging");
    if (e.type === "pointercancel") { renderLessons(); return; }
    if (layoutSignature(box) !== startOrder) saveDraggedLayout(box);
  };
  box.addEventListener("pointerup", finish);
  box.addEventListener("pointercancel", finish);

  // คีย์บอร์ด: โฟกัสที่ไอคอนลาก แล้วกด ↑ / ↓ เพื่อเลื่อนทีละตำแหน่ง
  box.addEventListener("keydown", e => {
    const handle = e.target.closest(".lesson-drag-handle");
    if (!handle || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const i = lessons.findIndex(l => l.id === handle.dataset.id);
    if (i >= 0) moveLesson(i, e.key === "ArrowUp" ? -1 : 1);
  });
}

// ย้ายแถวที่กำลังลากไปตามตำแหน่งนิ้ว/เมาส์ พร้อมอนิเมชันให้แถวอื่นเลื่อนหลบ
function updateDragPosition(box) {
  const { item, lastY } = dragState;
  const siblings = [...box.children].filter(c => c !== item);
  let before = null;
  for (const s of siblings) {
    const r = s.getBoundingClientRect();
    if (lastY < r.top + r.height / 2) { before = s; break; }
  }
  // ห้ามวางเหนือหัวบทแรก
  if (before && before === box.firstElementChild && before.classList.contains("chapter-head")) before = before.nextElementSibling;
  const alreadyThere = before ? item.nextElementSibling === before : item === box.lastElementChild;
  if (alreadyThere) return;

  const firstRects = new Map(siblings.map(s => [s, s.getBoundingClientRect().top]));
  box.insertBefore(item, before);
  siblings.forEach(s => {
    const dy = firstRects.get(s) - s.getBoundingClientRect().top;
    if (!dy) return;
    s.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" });
  });
  const layout = readLayout(box);
  const numbers = lessonNumbers(layout, chapters);
  [...box.querySelectorAll(".lesson-item")].forEach((c, i) => {
    c.querySelector(".lesson-num").textContent = numbers[i];
  });
}

// เลื่อนหน้าจออัตโนมัติเมื่อลากใกล้ขอบบน/ล่าง (กรณีมีเนื้อหาเยอะ)
function autoScrollLoop() {
  if (!dragState) return;
  const edge = 70, y = dragState.lastY;
  if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 5));
  else if (y > window.innerHeight - edge) window.scrollBy(0, Math.ceil((y - (window.innerHeight - edge)) / 5));
  if (dragState) updateDragPosition(document.getElementById("lessonList"));
  requestAnimationFrame(autoScrollLoop);
}

// อ่านลำดับและบทของแต่ละหัวข้อจากตำแหน่งบนหน้าจอ
function readLayout(box) {
  let chapterId = "";
  const out = [];
  [...box.children].forEach(c => {
    if (c.classList.contains("chapter-head")) chapterId = c.dataset.chapter;
    else if (c.classList.contains("lesson-item")) out.push({ id: c.dataset.id, chapterId });
  });
  return out;
}

function layoutSignature(box) {
  return JSON.stringify(readLayout(box));
}

function saveDraggedLayout(box) {
  const byId = Object.fromEntries(lessons.map(l => [l.id, l]));
  const next = readLayout(box).filter(x => byId[x.id]).map(x => ({ ...byId[x.id], chapterId: x.chapterId }));
  if (next.length !== lessons.length) { loadLessons(); return; }
  commitLayout(next, chapters);
}

// ---------------------------------------------------------
// โมดัลเพิ่ม/แก้ไขเนื้อหา
// ---------------------------------------------------------
// ช่องเลือกบทในโมดัล (ซ่อนถ้าหลักสูตรยังไม่มีบท)
function fillChapterSelect(selected) {
  const field = document.getElementById("lessonChapterField");
  const sel = document.getElementById("lessonChapter");
  field.style.display = chapters.length ? "block" : "none";
  sel.innerHTML = `<option value="">— ไม่จัดบท —</option>` +
    chapters.map((c, i) => `<option value="${c.id}">บทที่ ${i + 1}: ${escapeHtml(c.title)}</option>`).join("");
  sel.value = chapters.some(c => c.id === selected) ? selected : "";
}

function openLessonModal(type, chapterId) {
  editingLessonId = null;
  const last = chapters[chapters.length - 1];
  fillChapterSelect(chapterId || (last ? last.id : ""));
  lessonType = type;
  pendingAttachments = [];
  const titles = { content: "เพิ่มเนื้อหา (ข้อความ + เอกสาร/รูปภาพ)", video: "เพิ่มวิดีโอ", quiz: "เพิ่มแบบทดสอบ" };
  document.getElementById("lessonModalTitle").textContent = titles[type] || "เพิ่มเนื้อหา";
  document.getElementById("lessonTitle").value = "";
  document.getElementById("lessonEditor").innerHTML = "";
  document.getElementById("lessonTextBlock").style.display = type === "content" ? "block" : "none";
  document.getElementById("lessonDocBlock").style.display = type === "content" ? "block" : "none";
  document.getElementById("lessonVideoBlock").style.display = type === "video" ? "block" : "none";
  document.getElementById("lessonQuizBlock").style.display = type === "quiz" ? "block" : "none";
  resetDocUI();
  if (type === "video") {
    pendingDriveVideoFile = null;
    document.getElementById("videoUrlInput").value = "";
    resetVideoUI();
    setVideoMode("link");
  }
  if (type === "quiz") {
    quizQuestions = [];
    quizImageTargetIndex = null;
    quizImageUploadingIndex = null;
    document.getElementById("quizPassScore").value = 70;
    renderQuizQuestions();
  }
  document.getElementById("lessonModal").classList.add("open");
  lucide.createIcons();
}

function editLesson(id) {
  const l = lessons.find(x => x.id === id);
  if (!l) return;
  editingLessonId = id;
  fillChapterSelect(l.chapterId || "");
  // ค่าเก่า 'text'/'document' ถือเป็น 'content' เสมอตอนแก้ไข (รวมข้อความ+ไฟล์แนบเป็นบทเดียวกัน)
  // — บันทึกซ้ำจะย้ายข้อมูลไปรูปแบบใหม่โดยอัตโนมัติ
  lessonType = (l.type === "video" || l.type === "quiz") ? l.type : "content";

  if (Array.isArray(l.attachments)) {
    pendingAttachments = l.attachments.map(a => ({ ...a, webViewLink: a.url || a.webViewLink }));
  } else if (l.type === "document" && l.fileName) {
    pendingAttachments = [{ id: l.fileId, name: l.fileName, webViewLink: l.fileUrl, mimeType: l.fileMimeType, iconLink: l.fileIconLink }];
  } else {
    pendingAttachments = [];
  }

  const titles = { content: "แก้ไขเนื้อหา", video: "แก้ไขวิดีโอ", quiz: "แก้ไขแบบทดสอบ" };
  document.getElementById("lessonModalTitle").textContent = titles[lessonType] || "แก้ไขเนื้อหา";
  document.getElementById("lessonTitle").value = l.title || "";
  document.getElementById("lessonEditor").innerHTML = l.content || "";
  document.getElementById("lessonTextBlock").style.display = lessonType === "content" ? "block" : "none";
  document.getElementById("lessonDocBlock").style.display = lessonType === "content" ? "block" : "none";
  document.getElementById("lessonVideoBlock").style.display = lessonType === "video" ? "block" : "none";
  document.getElementById("lessonQuizBlock").style.display = lessonType === "quiz" ? "block" : "none";
  resetDocUI(true);
  if (l.type === "video") {
    resetVideoUI();
    if (l.videoMode === "upload") {
      pendingDriveVideoFile = { id: l.videoFileId, name: l.videoFileName, embedUrl: l.videoUrl };
      setVideoMode("upload");
      showVideoFileCard(pendingDriveVideoFile);
    } else {
      pendingDriveVideoFile = null;
      setVideoMode("link");
      document.getElementById("videoUrlInput").value = l.videoSourceUrl || "";
    }
  }
  if (l.type === "quiz") {
    quizQuestions = JSON.parse(JSON.stringify(l.questions || []));
    quizImageTargetIndex = null;
    quizImageUploadingIndex = null;
    document.getElementById("quizPassScore").value = l.passScore != null ? l.passScore : 70;
    renderQuizQuestions();
  }

  document.getElementById("lessonModal").classList.add("open");
  lucide.createIcons();
}

function closeLessonModal() {
  document.getElementById("lessonModal").classList.remove("open");
}

function saveLesson() {
  const title = document.getElementById("lessonTitle").value.trim();
  if (!title) { showToast("กรุณากรอกหัวข้อเนื้อหา", "error"); return; }

  const chapterId = document.getElementById("lessonChapter").value;
  const data = { title, type: lessonType, chapterId, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };

  if (lessonType === "content") {
    const html = document.getElementById("lessonEditor").innerHTML.trim();
    const hasHtmlContent = !!stripHtml(html).trim() || /<img/i.test(html);
    if (!hasHtmlContent && !pendingAttachments.length) {
      showToast("กรุณาใส่เนื้อหาข้อความ หรือแนบไฟล์เอกสาร/รูปภาพอย่างน้อย 1 อย่าง", "error");
      return;
    }
    data.content = hasHtmlContent ? html : "";
    data.attachments = pendingAttachments.map(f => ({
      id: f.id || null,
      name: f.name || "",
      url: f.webViewLink || f.url || "",
      mimeType: f.mimeType || "",
      iconLink: f.iconLink || "",
      previewUrl: f.previewUrl || null,
      imageUrl: f.imageUrl || null
    }));
    // เคลียร์ฟิลด์รูปแบบเก่า (ถ้าเดิมเป็นบทเรียนแบบ 'document' เดี่ยว) ไม่ให้ข้อมูลซ้ำซ้อนค้างอยู่
    data.fileId = firebase.firestore.FieldValue.delete();
    data.fileName = firebase.firestore.FieldValue.delete();
    data.fileUrl = firebase.firestore.FieldValue.delete();
    data.fileMimeType = firebase.firestore.FieldValue.delete();
    data.fileIconLink = firebase.firestore.FieldValue.delete();
  } else if (lessonType === "video") {
    data.videoMode = videoMode;
    if (videoMode === "link") {
      const raw = document.getElementById("videoUrlInput").value.trim();
      if (!raw) { showToast("กรุณาใส่ลิงก์วิดีโอ", "error"); return; }
      const embed = toEmbeddableVideoUrl(raw);
      if (!embed) { showToast("ลิงก์วิดีโอไม่ถูกต้อง — รองรับเฉพาะลิงก์ YouTube หรือ Vimeo เท่านั้น", "error"); return; }
      data.videoUrl = embed;
      data.videoSourceUrl = raw;
      data.videoFileId = firebase.firestore.FieldValue.delete();
      data.videoFileName = firebase.firestore.FieldValue.delete();
    } else {
      if (!pendingDriveVideoFile) { showToast("กรุณาอัปโหลดไฟล์วิดีโอก่อนบันทึก", "error"); return; }
      data.videoUrl = pendingDriveVideoFile.embedUrl;
      data.videoFileId = pendingDriveVideoFile.id;
      data.videoFileName = pendingDriveVideoFile.name;
      data.videoSourceUrl = firebase.firestore.FieldValue.delete();
    }
  } else if (lessonType === "quiz") {
    const passScore = Number(document.getElementById("quizPassScore").value);
    if (!passScore || passScore < 1 || passScore > 100) { showToast("กรุณากรอกเกณฑ์ผ่านเป็นตัวเลข 1-100", "error"); return; }
    if (!quizQuestions.length) { showToast("กรุณาเพิ่มอย่างน้อย 1 คำถาม", "error"); return; }
    for (let i = 0; i < quizQuestions.length; i++) {
      const q = quizQuestions[i];
      if (!q.text.trim()) { showToast(`กรุณากรอกคำถามข้อที่ ${i + 1}`, "error"); return; }
      if (q.options.length < 2 || q.options.some(o => !o.trim())) { showToast(`กรุณากรอกตัวเลือกให้ครบข้อที่ ${i + 1}`, "error"); return; }
      if (q.correct == null || q.correct < 0 || q.correct >= q.options.length) { showToast(`กรุณาเลือกเฉลยข้อที่ ${i + 1}`, "error"); return; }
    }
    data.questions = quizQuestions;
    data.passScore = passScore;
  }

  const isNew = !editingLessonId;
  const ref = isNew ? lessonsRef().doc() : lessonsRef().doc(editingLessonId);
  if (isNew) {
    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
    data.order = lessons.reduce((max, l) => Math.max(max, l.order || 0), 0) + 1;
  }
  const old = lessons.find(l => l.id === editingLessonId);
  const movedChapter = !!old && (old.chapterId || "") !== chapterId;
  if (movedChapter) data.order = lessons.reduce((max, l) => Math.max(max, l.order || 0), 0) + 1; // ไปท้ายบทใหม่

  // กันกดบันทึกซ้ำ (ต้นเหตุของรายการซ้ำและเลขลำดับซ้ำ)
  const btn = document.getElementById("lessonSaveBtn");
  if (btn.disabled) return;
  btn.disabled = true;

  ref.set(data, { merge: true }).then(() => {
    showToast("บันทึกเนื้อหาเรียบร้อย", "success");
    closeLessonModal();
    loadLessons();
  }).catch(err => showToast("บันทึกไม่สำเร็จ: " + err.message, "error"))
    .finally(() => { btn.disabled = false; });
}

function deleteLesson(id) {
  if (!confirm("ต้องการลบเนื้อหานี้หรือไม่? (ไฟล์ที่อัปโหลดไว้บน Google Drive จะไม่ถูกลบ)")) return;
  lessonsRef().doc(id).delete().then(() => {
    showToast("ลบเนื้อหาเรียบร้อย", "success");
    loadLessons();
  }).catch(err => showToast("ลบไม่สำเร็จ: " + err.message, "error"));
}

// ---------------------------------------------------------
// ตัวสร้างแบบทดสอบ (courses/{id}/lessons/{lessonId} type='quiz')
// quizQuestions: [{ text, options:[string,...], correct: index }]
// เกณฑ์ผ่าน (passScore) เก็บแยกไว้ที่ตัวหลักสูตร/บทเรียน ผู้เรียนทำซ้ำได้ไม่จำกัดครั้ง
// (การตรวจ/บันทึกคะแนนจริงจะอยู่ในหน้าเรียน course-player ที่จะเพิ่มภายหลัง)
// ---------------------------------------------------------
function addQuizQuestion() {
  quizQuestions.push({ text: "", image: null, options: ["", ""], correct: 0 });
  renderQuizQuestions();
}

function removeQuizQuestion(qi) {
  quizQuestions.splice(qi, 1);
  renderQuizQuestions();
}

function updateQuizQuestionText(qi, val) {
  quizQuestions[qi].text = val;
}

// เลือกไฟล์รูปภาพแนบกับคำถามข้อที่ qi — อัปโหลดขึ้น Google Drive ผ่าน pipeline เดียวกับรูปในเนื้อหา
function triggerQuizImageUpload(qi) {
  if (!editCourseId) { showToast("กรุณาบันทึกข้อมูลหลักสูตรก่อนแนบรูปภาพ", "error"); return; }
  quizImageTargetIndex = qi;
  document.getElementById("quizImageInput").click();
}

function handleQuizImageChosen(e) {
  const file = e.target.files[0];
  e.target.value = "";
  const qi = quizImageTargetIndex;
  quizImageTargetIndex = null;
  if (!file || qi == null || !quizQuestions[qi]) return;
  if (!file.type.startsWith("image/")) { showToast("กรุณาเลือกไฟล์รูปภาพเท่านั้น", "error"); return; }
  if (file.size > 5 * 1024 * 1024) { showToast("ขนาดรูปต้องไม่เกิน 5MB", "error"); return; }

  quizImageUploadingIndex = qi;
  renderQuizQuestions();

  uploadFileToDrive(file, editCourseId, () => {}, "image").then(driveFile => {
    quizQuestions[qi].image = { url: driveFile.imageUrl, name: file.name };
    showToast("แนบรูปภาพเรียบร้อย", "success");
  }).catch(err => {
    showToast("แนบรูปภาพไม่สำเร็จ: " + (err.message || err), "error");
  }).finally(() => {
    quizImageUploadingIndex = null;
    renderQuizQuestions();
  });
}

function removeQuizImage(qi) {
  if (!quizQuestions[qi]) return;
  quizQuestions[qi].image = null;
  renderQuizQuestions();
}

function addQuizOption(qi) {
  if (quizQuestions[qi].options.length >= 6) { showToast("เพิ่มตัวเลือกได้สูงสุด 6 ข้อ", "error"); return; }
  quizQuestions[qi].options.push("");
  renderQuizQuestions();
}

function removeQuizOption(qi, oi) {
  const q = quizQuestions[qi];
  if (q.options.length <= 2) { showToast("ต้องมีอย่างน้อย 2 ตัวเลือก", "error"); return; }
  q.options.splice(oi, 1);
  if (q.correct === oi) q.correct = 0;
  else if (q.correct > oi) q.correct -= 1;
  renderQuizQuestions();
}

function updateQuizOptionText(qi, oi, val) {
  quizQuestions[qi].options[oi] = val;
}

function setQuizCorrect(qi, oi) {
  quizQuestions[qi].correct = oi;
  renderQuizQuestions();
}

function renderQuizQuestions() {
  const box = document.getElementById("quizQuestionList");
  if (!quizQuestions.length) {
    box.innerHTML = `<div class="empty-state">
        <i data-lucide="help-circle" style="width:26px;height:26px;color:var(--text3)"></i>
        <div style="margin-top:8px;">ยังไม่มีคำถาม — กดปุ่ม "เพิ่มคำถาม" ด้านล่างเพื่อเริ่ม</div>
      </div>`;
    lucide.createIcons();
    return;
  }
  box.innerHTML = quizQuestions.map((q, qi) => `
    <div class="quiz-question-card">
      <div class="quiz-question-head">
        <span class="qnum">คำถามข้อที่ ${qi + 1}</span>
        <button type="button" class="icon-btn danger" onclick="removeQuizQuestion(${qi})" title="ลบคำถามนี้"><i data-lucide="trash-2" style="width:14px;height:14px"></i></button>
      </div>
      <input type="text" placeholder="พิมพ์คำถาม..." value="${escapeHtml(q.text)}"
        oninput="updateQuizQuestionText(${qi}, this.value)">
      <div class="quiz-question-image-row">
        <div class="quiz-question-image-box">
          ${quizImageUploadingIndex === qi
            ? `<div class="spinner-sm"></div>`
            : q.image && q.image.url
              ? `<img src="${q.image.url}" alt="${escapeHtml(q.image.name || "")}">`
              : `<i data-lucide="image" style="width:20px;height:20px"></i>`}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn-secondary" style="padding:6px 12px;font-size:12.5px;" onclick="triggerQuizImageUpload(${qi})" ${quizImageUploadingIndex === qi ? "disabled" : ""}>
            <i data-lucide="upload" style="width:13px;height:13px"></i>${q.image ? "เปลี่ยนรูปภาพ" : "แนบรูปภาพ"}
          </button>
          ${q.image ? `<button type="button" class="btn-secondary" style="padding:6px 12px;font-size:12.5px;" onclick="removeQuizImage(${qi})"><i data-lucide="trash-2" style="width:13px;height:13px"></i>ลบรูปภาพ</button>` : ""}
        </div>
      </div>
      ${q.options.map((opt, oi) => `
        <div class="quiz-option-row ${q.correct === oi ? "correct" : ""}">
          <input type="radio" name="qcorrect_${qi}" ${q.correct === oi ? "checked" : ""} onchange="setQuizCorrect(${qi}, ${oi})" title="ตั้งเป็นเฉลย">
          <span class="quiz-option-letter">${String.fromCharCode(65 + oi)}</span>
          <input type="text" placeholder="ตัวเลือกที่ ${oi + 1}" value="${escapeHtml(opt)}" oninput="updateQuizOptionText(${qi}, ${oi}, this.value)">
          ${q.options.length > 2 ? `<button type="button" class="icon-btn danger" onclick="removeQuizOption(${qi},${oi})" title="ลบตัวเลือกนี้"><i data-lucide="x" style="width:14px;height:14px"></i></button>` : ""}
        </div>`).join("")}
      <button type="button" class="btn-secondary" style="margin-top:10px;padding:6px 12px;font-size:12.5px;" onclick="addQuizOption(${qi})"><i data-lucide="plus" style="width:13px;height:13px"></i>เพิ่มตัวเลือก</button>
    </div>`).join("");
  lucide.createIcons();
}

// ---------------------------------------------------------
// เครื่องมือตกแต่งข้อความ (rich text ผ่าน contenteditable)
// ---------------------------------------------------------
function fmt(cmd) {
  document.getElementById("lessonEditor").focus();
  document.execCommand(cmd, false, null);
}
function fmtBlock(tag) {
  document.getElementById("lessonEditor").focus();
  document.execCommand("formatBlock", false, tag);
}
function fmtLink() {
  const url = prompt("ใส่ลิงก์ (URL):", "https://");
  if (!url) return;
  document.getElementById("lessonEditor").focus();
  document.execCommand("createLink", false, url);
}

// ---------------------------------------------------------
// อัปโหลดเอกสารขึ้น Google Drive (Shared Drive) — ใช้ shared/drive-upload.js
// ---------------------------------------------------------
function resetDocUI(keepAttachments) {
  if (!keepAttachments) pendingAttachments = [];
  document.getElementById("docProgressWrap").style.display = "none";
  document.getElementById("lessonFileInput").value = "";
  renderAttachmentList();
}

function handleFileChosen(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) uploadDocFile(file);
}
function handleFileDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("dragover");
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) uploadDocFile(file);
}

// อัปโหลดไฟล์แนบ 1 ไฟล์ขึ้น Drive แล้วเพิ่มเข้ารายการไฟล์แนบของบทเรียนนี้ (แนบได้หลายไฟล์ต่อเนื่อง)
function uploadDocFile(file) {
  if (!editCourseId) { showToast("กรุณาบันทึกข้อมูลหลักสูตรก่อนแนบไฟล์", "error"); return; }
  document.getElementById("docProgressWrap").style.display = "block";
  document.getElementById("docProgressFill").style.width = "0%";
  document.getElementById("docProgressText").textContent = "กำลังอัปโหลด " + file.name + "...";
  document.getElementById("lessonSaveBtn").disabled = true;

  uploadFileToDrive(file, editCourseId, pct => {
    document.getElementById("docProgressFill").style.width = pct + "%";
    document.getElementById("docProgressText").textContent = "กำลังอัปโหลด... " + pct + "%";
  }).then(res => {
    pendingAttachments.push(res);
    document.getElementById("docProgressWrap").style.display = "none";
    document.getElementById("lessonSaveBtn").disabled = false;
    renderAttachmentList();
    showToast("อัปโหลดไฟล์ขึ้น Google Drive เรียบร้อย", "success");
  }).catch(err => {
    document.getElementById("docProgressWrap").style.display = "none";
    document.getElementById("lessonSaveBtn").disabled = false;
    showToast("อัปโหลดไม่สำเร็จ: " + (err.message || err), "error");
  });
}

function removeAttachment(idx) {
  pendingAttachments.splice(idx, 1);
  renderAttachmentList();
}

// แสดงรายการไฟล์แนบทั้งหมดของบทเรียนนี้ (pendingAttachments) — แต่ละไฟล์ลบออกเป็นรายไฟล์ได้
function renderAttachmentList() {
  const box = document.getElementById("docAttachmentList");
  if (!pendingAttachments.length) { box.innerHTML = ""; return; }
  box.innerHTML = pendingAttachments.map((f, i) => {
    const isImage = (f.mimeType || "").startsWith("image/");
    const isPdf = f.mimeType === "application/pdf";
    const icon = isImage ? "image" : isPdf ? "file-text" : "paperclip";
    const typeLabel = isImage ? "รูปภาพ" : isPdf ? "เอกสาร PDF (แสดงในหน้าเรียนได้ทันที)" : "ไฟล์เอกสาร";
    const link = f.webViewLink || f.url;
    return `
    <div class="doc-file-card">
      <i data-lucide="${icon}" style="width:20px;height:20px;color:${isImage ? "var(--c-sky-deep)" : "var(--accent)"}"></i>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(f.name || "")}</div>
        <div class="hint">${typeLabel}${link ? ` · <a href="${link}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:700;">ดูตัวอย่าง</a>` : ""}</div>
      </div>
      <button type="button" class="icon-btn danger" onclick="removeAttachment(${i})" title="ลบไฟล์นี้"><i data-lucide="trash-2" style="width:14px;height:14px"></i></button>
    </div>`;
  }).join("");
  lucide.createIcons();
}

// ---------------------------------------------------------
// แทรกรูปภาพในเนื้อหาข้อความ (rich editor) — อัปโหลดขึ้น Google Drive
// (kind="image" ทำให้ Cloud Function เปิดสิทธิ์สาธารณะ + คืน imageUrl ที่ใช้เป็น <img src=""> ได้ตรงๆ)
// ---------------------------------------------------------
function insertLessonImage() {
  if (!editCourseId) { showToast("กรุณาบันทึกข้อมูลหลักสูตรก่อนแทรกรูปภาพ", "error"); return; }
  const editor = document.getElementById("lessonEditor");
  editor.focus();
  const sel = window.getSelection();
  savedEditorRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
  document.getElementById("lessonImageInput").click();
}

function handleLessonImageChosen(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) { showToast("กรุณาเลือกไฟล์รูปภาพเท่านั้น", "error"); return; }
  if (file.size > 5 * 1024 * 1024) { showToast("ขนาดรูปต้องไม่เกิน 5MB", "error"); return; }

  const editor = document.getElementById("lessonEditor");
  editor.focus();
  const sel = window.getSelection();
  if (savedEditorRange) { sel.removeAllRanges(); sel.addRange(savedEditorRange); }

  const placeholderId = "img-uploading-" + Date.now();
  document.execCommand("insertHTML", false,
    `<span id="${placeholderId}" class="editor-img-uploading">กำลังอัปโหลดรูปภาพ...</span>&nbsp;`);

  document.getElementById("lessonSaveBtn").disabled = true;
  uploadFileToDrive(file, editCourseId, () => {}, "image").then(driveFile => {
    const span = document.getElementById(placeholderId);
    const imgHtml = `<img src="${driveFile.imageUrl}" alt="${escapeHtml(file.name)}" style="max-width:100%;max-height:420px;object-fit:contain;border-radius:8px;margin:8px 0;display:block;">`;
    if (span) span.outerHTML = imgHtml;
    showToast("แทรกรูปภาพเรียบร้อย", "success");
  }).catch(err => {
    const span = document.getElementById(placeholderId);
    if (span) span.remove();
    showToast("แทรกรูปภาพไม่สำเร็จ: " + (err.message || err), "error");
  }).finally(() => {
    document.getElementById("lessonSaveBtn").disabled = false;
  });
}

// ---------------------------------------------------------
// วิดีโอ — 2 โหมด: 'link' (แนะนำ ฝัง YouTube/Vimeo) หรือ 'upload' (ไฟล์ขึ้น Google Drive)
// ---------------------------------------------------------
function setVideoMode(mode) {
  videoMode = mode === "upload" ? "upload" : "link";
  document.getElementById("videoModeLinkBtn").classList.toggle("mode-active", videoMode === "link");
  document.getElementById("videoModeUploadBtn").classList.toggle("mode-active", videoMode === "upload");
  document.getElementById("videoLinkBlock").style.display = videoMode === "link" ? "block" : "none";
  document.getElementById("videoUploadBlock").style.display = videoMode === "upload" ? "block" : "none";
}

// แปลงลิงก์ YouTube/Vimeo รูปแบบต่างๆ ให้เป็นลิงก์ embed ที่ใช้ใน <iframe> ได้ตรงๆ
// คืนค่า null ถ้าไม่ใช่ลิงก์ที่รองรับ
function toEmbeddableVideoUrl(raw) {
  let u;
  try { u = new URL((raw || "").trim()); } catch (e) { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, "");

  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return id ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (host === "youtube.com") {
    if (u.pathname === "/watch") {
      const id = u.searchParams.get("v");
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (u.pathname.startsWith("/embed/")) return u.toString();
    if (u.pathname.startsWith("/shorts/")) {
      const id = u.pathname.split("/")[2];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
  }
  if (host === "vimeo.com") {
    const id = u.pathname.split("/").filter(Boolean)[0];
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
  }
  if (host === "player.vimeo.com") return u.toString();

  return null;
}

function resetVideoUI() {
  document.getElementById("videoFileCard").style.display = "none";
  document.getElementById("videoProgressWrap").style.display = "none";
  document.getElementById("lessonVideoFileInput").value = "";
}

function handleVideoFileChosen(e) {
  const file = e.target.files[0];
  if (file) uploadVideoFile(file);
}
function handleVideoFileDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("dragover");
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) uploadVideoFile(file);
}

function uploadVideoFile(file) {
  if (!editCourseId) { showToast("กรุณาบันทึกข้อมูลหลักสูตรก่อนอัปโหลดวิดีโอ", "error"); return; }
  if (!file.type.startsWith("video/")) { showToast("กรุณาเลือกไฟล์วิดีโอเท่านั้น", "error"); return; }

  document.getElementById("videoFileCard").style.display = "none";
  document.getElementById("videoProgressWrap").style.display = "block";
  document.getElementById("videoProgressFill").style.width = "0%";
  document.getElementById("videoProgressText").textContent = "กำลังอัปโหลด " + file.name + "...";
  document.getElementById("lessonSaveBtn").disabled = true;

  uploadFileToDrive(file, editCourseId, pct => {
    document.getElementById("videoProgressFill").style.width = pct + "%";
    document.getElementById("videoProgressText").textContent = pct < 100
      ? "กำลังอัปโหลด... " + pct + "%"
      : "กำลังประมวลผลบน Google Drive...";
  }, "video").then(res => {
    pendingDriveVideoFile = res;
    document.getElementById("videoProgressWrap").style.display = "none";
    document.getElementById("lessonSaveBtn").disabled = false;
    showVideoFileCard(res);
    showToast("อัปโหลดวิดีโอขึ้น Google Drive เรียบร้อย", "success");
  }).catch(err => {
    document.getElementById("videoProgressWrap").style.display = "none";
    document.getElementById("lessonSaveBtn").disabled = false;
    showToast("อัปโหลดวิดีโอไม่สำเร็จ: " + (err.message || err), "error");
  });
}

function showVideoFileCard(f) {
  const box = document.getElementById("videoFileCard");
  box.style.display = "flex";
  box.innerHTML = `
    <i data-lucide="video" style="width:20px;height:20px;color:var(--c-amber-deep)"></i>
    <div style="flex:1;min-width:0;">
      <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(f.name || "")}</div>
      <div class="hint">ไฟล์วิดีโอ — อัปโหลดขึ้น Google Drive แล้ว</div>
    </div>
    <button type="button" class="icon-btn" onclick="document.getElementById('lessonVideoFileInput').click()" title="เปลี่ยนไฟล์"><i data-lucide="refresh-cw" style="width:14px;height:14px"></i></button>`;
  lucide.createIcons();
}


// ---------------------------------------------------------
// ขั้นที่ 3: เกียรติบัตร — เก็บที่ courses/{id}.certificate
// รูป (พื้นหลัง/โลโก้/ลายเซ็น) อัปโหลดผ่าน pipeline เดียวกับรูปในเนื้อหา (kind="image")
// ---------------------------------------------------------
function initCertUploaders() {
  if (certUploadersReady) return;
  certUploadersReady = true;
  Object.keys(CERT_IMAGES).forEach(k => {
    const c = CERT_IMAGES[k];
    certImg[k] = { url: "", file: null, removed: false };
    const host = document.querySelector('[data-up="' + k + '"]');
    host.innerHTML =
      '<div class="up-tile">' +
        '<div class="up-preview' + (c.sm ? ' sm' : '') + '" id="certPrev_' + k + '"></div>' +
        '<div class="up-body">' +
          '<div class="up-title">' + c.title + '</div>' +
          '<div class="hint">' + c.hint + '</div>' +
          '<div class="up-actions">' +
            '<button type="button" class="btn-secondary" id="certChoose_' + k + '" onclick="document.getElementById(\'certFile_' + k + '\').click()"></button>' +
            '<button type="button" class="btn-secondary" id="certDel_' + k + '" style="display:none;" onclick="clearCertImage(\'' + k + '\')">ลบรูป</button>' +
          '</div>' +
        '</div>' +
        '<input type="file" accept="image/*" id="certFile_' + k + '" style="display:none" onchange="chooseCertImage(\'' + k + '\', event)">' +
      '</div>';
    renderCertPreview(k);
  });
}

function renderCertPreview(k) {
  const st = certImg[k], box = document.getElementById("certPrev_" + k);
  const src = st.file ? URL.createObjectURL(st.file) : (st.removed ? "" : st.url);
  box.innerHTML = src
    ? '<img src="' + src + '" alt="">'
    : '<i data-lucide="' + CERT_IMAGES[k].icon + '" style="width:28px;height:28px"></i>';
  document.getElementById("certChoose_" + k).innerHTML =
    '<i data-lucide="upload" style="width:14px;height:14px"></i>' + (src ? "เปลี่ยนรูป" : "เลือกรูป");
  document.getElementById("certDel_" + k).style.display = src ? "inline-flex" : "none";
  if (window.lucide) lucide.createIcons();
}

function chooseCertImage(k, e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  if (!f.type.startsWith("image/")) { showToast("กรุณาเลือกไฟล์รูปภาพเท่านั้น", "error"); return; }
  if (f.size > 5 * 1024 * 1024) { showToast("ขนาดรูปต้องไม่เกิน 5MB", "error"); return; }
  certImg[k].file = f; certImg[k].removed = false;
  renderCertPreview(k);
}

function clearCertImage(k) {
  certImg[k].file = null; certImg[k].removed = true;
  renderCertPreview(k);
}

function loadCertSettings() {
  db.collection("courses").doc(editCourseId).get().then(snap => {
    const c = (snap.data() || {}).certificate || {};
    const set = (id, v) => { document.getElementById(id).value = v == null ? "" : v; };
    document.getElementById("certEnabled").checked = c.enabled !== false;
    set("certTitle", c.title); set("certOrg", c.orgName); set("certHours", c.hours);
    set("certLead", c.leadText); set("certBodyText", c.bodyText); set("certFooter", c.footerNote);
    const sg = c.signers || [];
    set("certSign1Name", sg[0] && sg[0].name); set("certSign1Role", sg[0] && sg[0].role);
    set("certSign2Name", sg[1] && sg[1].name); set("certSign2Role", sg[1] && sg[1].role);
    certImg.bg.url = c.bgUrl || ""; certImg.logo.url = c.logoUrl || "";
    certImg.sign1.url = (sg[0] && sg[0].signUrl) || ""; certImg.sign2.url = (sg[1] && sg[1].signUrl) || "";
    Object.keys(certImg).forEach(k => { certImg[k].file = null; certImg[k].removed = false; renderCertPreview(k); });
  });
}

// อัปโหลดรูปที่เลือกใหม่ (ถ้ามี) แล้วคืน URL สุดท้ายของแต่ละรูป
async function resolveCertImages() {
  const out = {};
  for (const k of Object.keys(certImg)) {
    const st = certImg[k];
    if (st.file) {
      const df = await uploadFileToDrive(st.file, editCourseId, () => {}, "image");
      if (!df.imageUrl) throw new Error("อัปโหลดรูปไม่ได้ลิงก์กลับมา — ตรวจสอบ Google Drive API และ Cloud Function");
      out[k] = df.imageUrl;
    } else {
      out[k] = st.removed ? "" : st.url;
    }
  }
  return out;
}

async function saveCertSettings() {
  const btn = document.getElementById("certSaveBtn");
  const v = id => document.getElementById(id).value.trim();
  btn.disabled = true;
  try {
    const img = await resolveCertImages();
    const hours = parseFloat(v("certHours"));
    const signers = [
      { name: v("certSign1Name"), role: v("certSign1Role"), signUrl: img.sign1 },
      { name: v("certSign2Name"), role: v("certSign2Role"), signUrl: img.sign2 }
    ].filter(s => s.name || s.role || s.signUrl);
    const certificate = {
      enabled: document.getElementById("certEnabled").checked,
      title: v("certTitle"), orgName: v("certOrg"),
      hours: isNaN(hours) ? "" : hours,
      leadText: v("certLead"), bodyText: v("certBodyText"), footerNote: v("certFooter"),
      bgUrl: img.bg, logoUrl: img.logo, signers
    };
    // set (ไม่ merge ฟิลด์ certificate) เพื่อให้ signers ที่ถูกลบหายไปจริง
    await db.collection("courses").doc(editCourseId).update({
      certificate, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    showToast("บันทึกการตั้งค่าเกียรติบัตรเรียบร้อย", "success");
    loadCertSettings();
  } catch (err) {
    showToast("บันทึกไม่สำเร็จ: " + (err.message || err), "error");
  } finally {
    btn.disabled = false;
  }
}

// รวมค่าจากฟอร์มปัจจุบัน (รูปที่เพิ่งเลือกใช้ blob URL ชั่วคราว) ไว้แสดงตัวอย่างโดยไม่ต้องบันทึกก่อน
function collectCertDesign() {
  const v = id => document.getElementById(id).value.trim();
  const src = k => certImg[k].file ? URL.createObjectURL(certImg[k].file) : (certImg[k].removed ? "" : certImg[k].url);
  const hours = parseFloat(v("certHours"));
  return {
    title: v("certTitle"), orgName: v("certOrg"), hours: isNaN(hours) ? "" : hours,
    leadText: v("certLead"), bodyText: v("certBodyText"), footerNote: v("certFooter"),
    bgUrl: src("bg"), logoUrl: src("logo"),
    signers: [
      { name: v("certSign1Name"), role: v("certSign1Role"), signUrl: src("sign1") },
      { name: v("certSign2Name"), role: v("certSign2Role"), signUrl: src("sign2") }
    ].filter(x => x.name || x.role || x.signUrl)
  };
}

function previewCert() {
  const frame = document.getElementById("certPreviewFrame");
  const send = () => frame.contentWindow.postMessage({
    type: "cert-preview",
    design: collectCertDesign(),
    courseTitle: document.getElementById("cTitle").value.trim() || "ชื่อหลักสูตร"
  }, location.origin);
  frame.onload = send;
  frame.src = "certificate.html?embed=1&t=" + Date.now();
  document.getElementById("certPreviewModal").classList.add("open");
}

function closeCertPreview() {
  document.getElementById("certPreviewModal").classList.remove("open");
  document.getElementById("certPreviewFrame").src = "about:blank";
}

// ลบหลักสูตรที่กำลังแก้ไขอยู่ — สำเร็จแล้วกลับไปหน้า "หลักสูตรที่เป็นเจ้าของ"
function askDeleteThisCourse() {
  if (!editCourseId) return;
  openDeleteCourse({ id: editCourseId, title: document.getElementById("cTitle").value.trim() }, () => {
    setTimeout(() => { window.location.href = courseListUrl(); }, 600);
  });
}
