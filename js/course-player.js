// =========================================================
// NP-LearnLab — หน้าเรียน (course-player.html)
// ผู้เรียนที่สมัครหลักสูตรแล้วเข้ามาดูเนื้อหา/ทำแบบทดสอบ/ติดตามความคืบหน้าที่นี่
//
// การไหลของการเรียน (ออกแบบให้ผู้เรียนไม่ต้องคิดว่าต้องกดอะไรต่อ):
//   • เนื้อหา/วิดีโอ : อ่าน/ดูจบ → กดปุ่มเดียว "เรียนจบแล้ว · ไปบทถัดไป" → บันทึก + เลื่อนไปบทถัดไปให้เอง
//   • แบบทดสอบ       : ผ่านเกณฑ์ → บันทึก + นับถอยหลัง 3 วินาทีแล้วไปบทถัดไปเอง (กด "อยู่หน้านี้ต่อ" เพื่อดูเฉลยได้)
//   • บทสุดท้าย      : เรียนจบหลักสูตร → popup แสดงความยินดี + ปุ่มดูเกียรติบัตร (เปิดเป็น popup ดาวน์โหลดได้)
//   • เข้าหน้านี้ใหม่ : เปิดบทที่ค้างอยู่ต่อจากเดิมอัตโนมัติ
// =========================================================

let playerUser = null;
let playerCourseId = null;
let playerEnrollId = null;
let playerCourse = null;
let playerLessons = [];
let playerEnrollment = null;
let activeLessonId = null;

// state ชั่วคราวของแบบทดสอบที่กำลังทำอยู่ (ยังไม่ส่ง)
let quizPicked = {};    // { questionIndex: optionIndex }
let quizSubmitted = false;

let swapToken = 0;          // กันสลับบทซ้อนกันตอนกดรัว ๆ
let autoTimer = null;       // ตัวนับถอยหลังไปบทถัดไป (หลังผ่านแบบทดสอบ)
const justCompleted = new Set(); // บทที่เพิ่งเรียนจบ (ไว้เล่นอนิเมชันติ๊กถูกเฉพาะบทนั้น)
const AUTO_ADVANCE_MS = 3500;

guardPage(["user"], (user, profile) => {
  renderShell("user", "my-courses.html", profile);
  playerUser = user;

  const params = new URLSearchParams(window.location.search);
  playerCourseId = params.get("id");
  if (!playerCourseId) {
    showToast("ไม่พบหลักสูตรที่ต้องการ", "error");
    window.location.href = "my-courses.html";
    return;
  }
  playerEnrollId = user.uid + "_" + playerCourseId;
  loadEverything();
});

function loadEverything() {
  Promise.all([
    db.collection("enrollments").doc(playerEnrollId).get(),
    db.collection("courses").doc(playerCourseId).get(),
    db.collection("courses").doc(playerCourseId).collection("lessons").orderBy("order", "asc").get()
  ]).then(([enrollSnap, courseSnap, lessonSnap]) => {
    if (!enrollSnap.exists) {
      showToast("คุณยังไม่ได้สมัครเรียนหลักสูตรนี้", "error");
      window.location.href = "courses.html";
      return;
    }
    if (!courseSnap.exists) {
      showToast("ไม่พบหลักสูตรนี้ อาจถูกลบไปแล้ว", "error");
      window.location.href = "my-courses.html";
      return;
    }
    playerEnrollment = { id: enrollSnap.id, ...enrollSnap.data() };
    playerCourse = { id: courseSnap.id, ...courseSnap.data() };
    playerLessons = arrangeLessons(lessonSnap.docs.map(d => ({ id: d.id, ...d.data() })), playerCourse.chapters);
    if (!Array.isArray(playerEnrollment.completedLessonIds)) playerEnrollment.completedLessonIds = [];

    renderHeader();

    if (playerLessons.length) {
      // เปิดบทที่ค้างอยู่ (บทแรกที่ยังไม่เรียน) ถ้าเรียนครบแล้วเปิดบทแรกเพื่อทบทวน
      const resume = playerLessons.find(l => !playerEnrollment.completedLessonIds.includes(l.id)) || playerLessons[0];
      selectLesson(resume.id, { instant: true });
    } else {
      renderLessonNav();
      document.getElementById("lessonContent").innerHTML = `<div class="empty-state">
        <i data-lucide="layers" style="width:30px;height:30px;color:var(--text3)"></i>
        <div style="margin-top:8px;">หลักสูตรนี้ยังไม่มีเนื้อหา กรุณาตรวจสอบใหม่ภายหลัง</div></div>`;
      lucide.createIcons();
    }
    watchLive();           // ติดตามการแก้ไข/ลบหลักสูตรขณะกำลังเรียน
    reconcileCompletion(); // เผื่อกรณีผู้สอนลบบทที่ยังไม่เรียน ทำให้เรียนครบตามเนื้อหาปัจจุบันแล้ว
  }).catch(err => {
    console.error(err);
    showToast("โหลดข้อมูลไม่สำเร็จ: " + err.message, "error");
    document.getElementById("lessonContent").innerHTML = `<div class="empty-state">เกิดข้อผิดพลาดในการโหลดข้อมูล กรุณารีเฟรชหน้า</div>`;
  });
}

function renderHeader() {
  document.getElementById("courseTitleEl").textContent = playerCourse.title || "หลักสูตร";
  document.getElementById("courseSubEl").textContent = playerCourse.description || "";

  const bannerEl = document.getElementById("playerBanner");
  if (playerCourse.coverUrl) {
    bannerEl.style.display = "flex";
    bannerEl.innerHTML = `<img src="${playerCourse.coverUrl}" alt="" onerror="this.parentElement.style.display='none';">`;
  } else {
    bannerEl.style.display = "none";
  }

  document.getElementById("progressRow").style.display = "block";
  updateProgressUI();
}

function courseCertEnabled() {
  return !(playerCourse && playerCourse.certificate && playerCourse.certificate.enabled === false);
}

function courseChapters() {
  return (playerCourse && playerCourse.chapters) || [];
}
// หลักสูตรที่แบ่งบท เรียกรายการย่อยว่า "หัวข้อ" / ที่ไม่แบ่ง เรียก "บท" เหมือนเดิม
function unitName() {
  return courseChapters().length ? "หัวข้อ" : "บท";
}

function updateProgressUI() {
  const total = playerLessons.length;
  const done = validDoneCount();
  const pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById("progressPct").textContent = pct + "% · " + done + "/" + total + " " + unitName();
  document.getElementById("progressFill").style.width = pct + "%";
  const badge = document.getElementById("progressBadge");
  const isDone = playerEnrollment.status === "completed";
  badge.className = "badge " + (isDone ? "green" : "sky");
  badge.textContent = isDone ? (done < total ? "เรียนจบแล้ว · มีบทเรียนใหม่ " + (total - done) + " " + unitName() : "เรียนจบแล้ว") : "กำลังเรียน";

  // ปุ่มดูเกียรติบัตร (โผล่เมื่อเรียนจบและมีเกียรติบัตรแล้ว)
  const act = document.getElementById("progressActions");
  if (act) {
    const show = isDone && courseCertEnabled() && playerEnrollment.certificateUrl;
    if (show && !act.firstChild) {
      act.innerHTML = `<button class="btn-secondary" style="padding:8px 16px;font-size:12.5px;" onclick="viewCertificate()"><i data-lucide="award" style="width:14px;height:14px"></i>ดูเกียรติบัตร</button>`;
      lucide.createIcons();
    } else if (!show) {
      act.innerHTML = "";
    }
  }
}

// การเรียนต้องเรียงตามลำดับ — บทที่ i ปลดล็อกได้ก็ต่อเมื่อบทที่ i-1 "เรียนแล้ว/ผ่านแล้ว" เท่านั้น
// (บทแรกปลดล็อกเสมอ)
function isLessonUnlocked(index) {
  if (index <= 0) return true;
  // ที่เรียนแล้วเปิดได้เสมอ แม้ผู้สอนย้ายลำดับภายหลัง
  if (playerEnrollment.completedLessonIds.includes(playerLessons[index].id)) return true;
  const prev = playerLessons[index - 1];
  return playerEnrollment.completedLessonIds.includes(prev.id);
}

function lockedLessonClick() {
  showToast("ต้องเรียนบทก่อนหน้าให้จบก่อน จึงจะเปิดบทนี้ได้", "error");
}

function lessonMeta(l) {
  const hasAttachments = (l.attachments && l.attachments.length) || (l.type === "document" && l.fileName);
  const hasText = !!(l.content && l.content.trim());
  const icon = l.type === "quiz" ? "help-circle" : l.type === "video" ? "video"
    : (hasText && hasAttachments) ? "layers" : hasAttachments ? "paperclip" : "align-left";
  const typeLabel = l.type === "quiz" ? "แบบทดสอบ" : l.type === "video" ? "วิดีโอ"
    : (hasText && hasAttachments) ? "เนื้อหา + ไฟล์แนบ" : hasAttachments ? "เอกสารแนบ" : "เนื้อหา";
  return { icon, typeLabel };
}

function renderLessonNav() {
  const box = document.getElementById("lessonNav");
  const total = playerLessons.length;
  const done = validDoneCount();
  const activeIdx = playerLessons.findIndex(l => l.id === activeLessonId);
  const activeLesson = playerLessons[activeIdx];

  const head = `
    <div class="lesson-nav-head"><span class="ttl">บทเรียนทั้งหมด</span><span class="cnt">เรียนแล้ว ${done}/${total}</span></div>
    <button class="lesson-nav-toggle" onclick="toggleLessonNav()" aria-expanded="${box.classList.contains("open")}">
      <i data-lucide="list" style="width:18px;height:18px;flex-shrink:0;color:var(--accent)"></i>
      <span class="t"><b>${escapePlayerHtml(activeLesson ? (activeLesson.title || "(ไม่มีชื่อ)") : "เลือกบทเรียน")}</b>
        <span>${activeLesson ? unitName() + "ที่ " + (activeIdx + 1) + " จาก " + total + " · " : ""}เรียนแล้ว ${done}/${total}</span></span>
      <i class="chev" data-lucide="chevron-down" style="width:18px;height:18px;flex-shrink:0"></i>
    </button>`;

  const chapters = courseChapters();
  const numbers = lessonNumbers(playerLessons, chapters);
  let lastChapter = -1;
  const items = playerLessons.map((l, i) => {
    const isDone = playerEnrollment.completedLessonIds.includes(l.id);
    const unlocked = isLessonUnlocked(i);
    const isActive = l.id === activeLessonId;
    const { icon, typeLabel } = lessonMeta(l);
    const statusInner = isDone
      ? '<i data-lucide="check" style="width:14px;height:14px"></i>'
      : (!unlocked ? '<i data-lucide="lock" style="width:12px;height:12px"></i>' : numbers[i]);
    const state = isActive ? '<span class="lesson-state now">กำลังเรียน</span>'
      : isDone ? '<span class="lesson-state done">เรียนแล้ว</span>'
      : !unlocked ? '<span class="lesson-state lock">ยังล็อก</span>' : "";
    const ci = chapterIndexOf(l, chapters);
    let heading = "";
    if (ci !== lastChapter && ci >= 0) heading = `<div class="player-chapter">บทที่ ${ci + 1}: ${escapePlayerHtml(chapters[ci].title)}</div>`;
    lastChapter = ci;
    return heading + `
    <button class="player-lesson-btn ${isActive ? "active" : ""} ${!unlocked ? "locked" : ""}"
      onclick="${unlocked ? `selectLesson('${l.id}')` : "lockedLessonClick()"}" ${!unlocked ? 'title="เรียนบทก่อนหน้าให้จบก่อน"' : ""} ${isActive ? 'aria-current="step"' : ""}>
      <div class="player-lesson-status ${isDone ? "done" : ""} ${isDone && justCompleted.has(l.id) ? "just" : ""} ${!unlocked ? "locked" : ""}">${statusInner}</div>
      <div class="player-lesson-btn-body">
        <div class="player-lesson-btn-title">${escapePlayerHtml(l.title || "(ไม่มีชื่อ)")}</div>
        <div class="player-lesson-btn-meta">${state}${typeLabel}</div>
      </div>
      <i data-lucide="${!unlocked ? "lock" : icon}" style="width:14px;height:14px;flex-shrink:0;color:var(--text3)"></i>
    </button>`;
  }).join("");

  box.innerHTML = head + `<div class="player-lesson-list"><div>${items}</div></div>`;
  lucide.createIcons();
}

function toggleLessonNav() {
  const box = document.getElementById("lessonNav");
  const open = box.classList.toggle("open");
  const t = box.querySelector(".lesson-nav-toggle");
  if (t) t.setAttribute("aria-expanded", open);
}
function closeLessonNavMobile() {
  const box = document.getElementById("lessonNav");
  if (box) box.classList.remove("open");
}

function escapePlayerHtml(s) {
  return (s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function scrollToPlayerTop() {
  const lay = document.getElementById("playerLayout");
  if (!lay) return;
  const r = lay.getBoundingClientRect();
  const offset = window.innerWidth <= 860 ? 130 : 80;
  if (r.top < 0 || r.top > window.innerHeight * 0.6) {
    window.scrollTo({ top: window.scrollY + r.top - offset, behavior: window.NP_REDUCED_MOTION ? "auto" : "smooth" });
  }
}

// ---------------------------------------------------------
// เปิดบทเรียน (มีอนิเมชันเลื่อนออก/เข้า ตามทิศทางไปข้างหน้า/ย้อนกลับ)
// opts: { dir: 'fwd' | 'back', instant: true } — instant = ไม่เล่นอนิเมชัน/ไม่เลื่อนหน้าจอ
// ---------------------------------------------------------
function selectLesson(lessonId, opts) {
  opts = opts || {};
  const idx = playerLessons.findIndex(x => x.id === lessonId);
  if (idx > 0 && !isLessonUnlocked(idx)) { lockedLessonClick(); return; }

  cancelAutoAdvance();
  const prevIdx = playerLessons.findIndex(x => x.id === activeLessonId);
  const dir = opts.dir || (prevIdx > idx ? "back" : "fwd");
  const first = activeLessonId == null || !!opts.instant;
  const token = ++swapToken;

  activeLessonId = lessonId;
  quizPicked = {};
  quizSubmitted = false;
  renderLessonNav();
  closeLessonNavMobile();

  const contentEl = document.getElementById("lessonContent");
  const doRender = () => {
    if (token !== swapToken) return;
    renderActiveLesson();
    contentEl.classList.remove("lesson-leave");
    contentEl.classList.toggle("back", dir === "back");
    if (!window.NP_REDUCED_MOTION && !opts.instant) {
      contentEl.classList.remove("lesson-in");
      void contentEl.offsetWidth;
      contentEl.classList.add("lesson-in");
    }
    if (!opts.instant) scrollToPlayerTop();
  };

  if (first || window.NP_REDUCED_MOTION) {
    doRender();
  } else {
    contentEl.classList.toggle("back", dir === "back");
    contentEl.classList.add("lesson-leave");
    setTimeout(doRender, 140);
  }
}

function renderActiveLesson() {
  const contentEl = document.getElementById("lessonContent");
  const l = playerLessons.find(x => x.id === activeLessonId);
  if (!l) { contentEl.innerHTML = ""; return; }
  const isDone = playerEnrollment.completedLessonIds.includes(l.id);

  if (l.type === "content" || l.type === "text" || l.type === "document") {
    renderContentLesson(l, isDone);
  } else if (l.type === "video") {
    renderVideoLesson(l, isDone);
  } else if (l.type === "quiz") {
    renderQuiz(l, isDone);
  }
  lucide.createIcons();
}

// หัวบท: "บทที่ 2 จาก 6" + ประเภทบทเรียน + สถานะ
function lessonHeadHtml(l, isDone) {
  const idx = playerLessons.findIndex(x => x.id === l.id);
  const { icon, typeLabel } = lessonMeta(l);
  const chapters = courseChapters();
  const ci = chapterIndexOf(l, chapters);
  return `
    ${ci >= 0 ? `<div class="lesson-chapter-name">บทที่ ${ci + 1}: ${escapePlayerHtml(chapters[ci].title)}</div>` : ""}
    <div class="lesson-head">
      <span class="lesson-step-pill">${unitName()}ที่ ${idx + 1} จาก ${playerLessons.length}</span>
      <span class="player-type-badge"><i data-lucide="${icon}" style="width:12px;height:12px"></i>${typeLabel}</span>
      ${isDone ? `<span class="lesson-done-tag"><i data-lucide="check-circle-2" style="width:14px;height:14px"></i>เรียนแล้ว</span>` : ""}
    </div>
    <h2 style="margin-top:0;margin-bottom:6px;">${escapePlayerHtml(l.title || "")}</h2>`;
}

// ---------------------------------------------------------
// แถบปุ่มท้ายบท (ติดขอบล่างจอ): ย้อนกลับ | ปุ่มหลักปุ่มเดียวที่บอกว่า "ทำอะไรต่อ"
// ---------------------------------------------------------
function backBtnHtml(l) {
  const idx = playerLessons.findIndex(x => x.id === l.id);
  const prev = playerLessons[idx - 1];
  return prev ? `<button class="btn-ghost" onclick="selectLesson('${prev.id}',{dir:'back'})"><i data-lucide="chevron-left" style="width:15px;height:15px"></i>ย้อนกลับ</button>` : "";
}

// ปุ่ม "ไปบทถัดไป" (ใช้เมื่อบทนี้เรียนผ่านแล้ว) — ถ้าเป็นบทสุดท้ายจะกลายเป็นปุ่มดูเกียรติบัตร/สรุปผล
function nextBtnHtml(currentId) {
  const idx = playerLessons.findIndex(x => x.id === currentId);
  const next = playerLessons[idx + 1];
  if (next) {
    return `
    <button class="btn-next" id="ctaBtn" onclick="selectLesson('${next.id}',{dir:'fwd'})">
      <span><span style="display:block;">ไปบทถัดไป</span><span class="btn-next-sub">${escapePlayerHtml(next.title || unitName() + "ที่ " + (idx + 2))}</span></span>
      <i data-lucide="arrow-right" style="width:16px;height:16px;flex-shrink:0;"></i>
    </button>`;
  }
  if (playerEnrollment.status === "completed" && courseCertEnabled()) {
    return `
    <button class="btn-next finish" id="ctaBtn" onclick="viewCertificate()">
      <span><span style="display:block;">เรียนครบทุกบทแล้ว</span><span class="btn-next-sub">ดูเกียรติบัตรของคุณ</span></span>
      <i data-lucide="award" style="width:16px;height:16px;flex-shrink:0;"></i>
    </button>`;
  }
  return `<div class="player-course-done"><i data-lucide="check-circle" style="width:16px;height:16px"></i>เรียนครบทุกบทแล้ว</div>`;
}

// ปุ่มหลักของบทเนื้อหา/วิดีโอที่ยังไม่เรียนจบ: กดครั้งเดียว = บันทึก + ไปต่อ
function completeBtnHtml(l) {
  const idx = playerLessons.findIndex(x => x.id === l.id);
  const next = playerLessons[idx + 1];
  return `
    <button class="btn-next ${next ? "" : "finish"}" id="ctaBtn" onclick="completeAndNext('${l.id}')">
      <span>
        <span style="display:block;">${next ? "เรียนจบแล้ว · ไปบทถัดไป" : "เรียนจบแล้ว · จบหลักสูตร"}</span>
        <span class="btn-next-sub">${next ? escapePlayerHtml(next.title || unitName() + "ที่ " + (idx + 2)) : "รับเกียรติบัตรของคุณ"}</span>
      </span>
      <i data-lucide="${next ? "arrow-right" : "award"}" style="width:16px;height:16px;flex-shrink:0;"></i>
    </button>`;
}

function lessonFooterHtml(l, isDone) {
  return `
    <div class="player-lesson-footer">
      <div class="footer-left">${backBtnHtml(l)}${isDone ? "" : `<span class="footer-hint">อ่าน/ดูจบแล้วกดปุ่มด้านขวาเพื่อไปต่อ</span>`}</div>
      ${isDone ? nextBtnHtml(l.id) : completeBtnHtml(l)}
    </div>`;
}

function renderVideoLesson(l, isDone) {
  document.getElementById("lessonContent").innerHTML = `
    ${lessonHeadHtml(l, isDone)}
    ${l.videoUrl
      ? `<div class="player-video-wrap"><iframe src="${l.videoUrl}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`
      : `<div class="empty-state">ยังไม่มีวิดีโอ</div>`}
    ${lessonFooterHtml(l, isDone)}`;
}

// ---------------------------------------------------------
// บทเรียนแบบ "เนื้อหา" — ข้อความและ/หรือไฟล์แนบ (รองรับหลายไฟล์) อยู่ในหน้าเดียวกัน
// รองรับข้อมูลรูปแบบเก่าด้วย: type='text' (มีแต่ข้อความ) และ type='document' (ไฟล์แนบเดี่ยว)
// ไฟล์ PDF จะแสดงให้อ่านได้ทันทีแบบฝังในหน้า ไม่ต้องกดเปิดไฟล์แยก
// ---------------------------------------------------------
function renderContentLesson(l, isDone) {
  const contentEl = document.getElementById("lessonContent");

  const attachments = Array.isArray(l.attachments) ? l.attachments
    : (l.type === "document" && l.fileName)
      ? [{ name: l.fileName, url: l.fileUrl, mimeType: l.fileMimeType, previewUrl: null, imageUrl: null }]
      : [];
  const hasText = !!(l.content && l.content.trim());
  const hasAttachments = attachments.length > 0;

  let textHtml = "";
  if (hasText) {
    textHtml = `
      ${hasAttachments ? `<div class="player-section-label">เนื้อหา</div>` : ""}
      <div style="font-size:14px;line-height:1.8;">${l.content}</div>`;
  }

  let attachHtml = "";
  if (hasAttachments) {
    attachHtml = `
      ${hasText ? `<div class="player-section-label">ไฟล์แนบ${attachments.length > 1 ? ` (${attachments.length} ไฟล์)` : ""}</div>` : ""}
      ${attachments.map(a => renderAttachmentBlock(a)).join("")}`;
  }

  if (!hasText && !hasAttachments) {
    textHtml = `<p style="color:var(--text3);">ยังไม่มีเนื้อหา</p>`;
  }

  contentEl.innerHTML = `
    ${lessonHeadHtml(l, isDone)}
    ${textHtml}
    ${attachHtml}
    ${lessonFooterHtml(l, isDone)}`;
  lucide.createIcons();
}

// แสดงไฟล์แนบ 1 ไฟล์: PDF → ฝัง iframe อ่านได้ทันที, รูปภาพ → แสดงเป็น <img>, อื่นๆ → การ์ดไฟล์ + ปุ่มเปิดไฟล์
function renderAttachmentBlock(a) {
  const mime = a.mimeType || "";
  const isPdf = mime === "application/pdf";
  const isImage = mime.startsWith("image/");
  const link = a.url || a.webViewLink || "";

  if (isPdf && a.previewUrl) {
    return `
      <div class="player-attachment-block">
        <div class="player-attachment-name"><i data-lucide="file-text" style="width:14px;height:14px"></i>${escapePlayerHtml(a.name || "เอกสาร PDF")}</div>
        <div class="player-pdf-wrap"><iframe src="${a.previewUrl}" allow="autoplay"></iframe></div>
        ${link ? `<div style="margin-top:6px;"><a class="btn-secondary" href="${link}" target="_blank" rel="noopener"><i data-lucide="external-link" style="width:13px;height:13px"></i>เปิดในแท็บใหม่</a></div>` : ""}
      </div>`;
  }
  if (isImage && a.imageUrl) {
    return `
      <div class="player-attachment-block">
        <div class="player-attachment-name"><i data-lucide="image" style="width:14px;height:14px"></i>${escapePlayerHtml(a.name || "รูปภาพ")}</div>
        <img class="player-attachment-image" src="${a.imageUrl}" alt="${escapePlayerHtml(a.name || "")}" onerror="this.replaceWith(document.createTextNode(''));">
      </div>`;
  }
  // ไฟล์ประเภทอื่น (Word/PowerPoint/Excel ฯลฯ) หรือไฟล์ที่ยังไม่มีลิงก์ preview สาธารณะ — แสดงเป็นการ์ดไฟล์
  return `
    <div class="player-attachment-block">
      <div class="player-doc-card">
        <i data-lucide="${isImage ? "image" : "file-text"}" style="width:26px;height:26px;color:${isImage ? "var(--c-sky-deep)" : "var(--accent)"}"></i>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:14px;">${escapePlayerHtml(a.name || "ไฟล์แนบ")}</div>
          <div class="hint">${isImage ? "รูปภาพ" : "ไฟล์เอกสาร"} — จัดเก็บบน Google Drive</div>
        </div>
        ${link ? `<a class="btn-secondary" href="${link}" target="_blank" rel="noopener"><i data-lucide="external-link" style="width:14px;height:14px"></i>เปิดไฟล์</a>` : ""}
      </div>
    </div>`;
}

// ---------------------------------------------------------
// กดปุ่มหลัก "เรียนจบแล้ว · ไปบทถัดไป"
// บันทึกแบบ optimistic: อัปเดตหน้าจอ + ไปบทถัดไปทันที แล้วค่อยบันทึกเบื้องหลัง (ถ้าพลาดจะย้อนกลับพร้อมแจ้งเตือน)
// ---------------------------------------------------------
function completeAndNext(lessonId) {
  const idx = playerLessons.findIndex(x => x.id === lessonId);
  const next = playerLessons[idx + 1];
  const btn = document.getElementById("ctaBtn");
  if (btn) btn.classList.add("is-busy");

  markLessonComplete(lessonId, { silent: true });
  if (next) {
    // เว้นจังหวะสั้น ๆ ให้เห็นติ๊กถูกในเมนูบทเรียน ก่อนเลื่อนไปบทถัดไป
    setTimeout(() => { if (activeLessonId === lessonId) selectLesson(next.id, { dir: "fwd" }); }, 220);
  } else {
    // บทสุดท้าย: แสดงสถานะ "เรียนแล้ว" ที่ท้ายบท (popup เรียนจบจะเด้งขึ้นมาเอง)
    setTimeout(() => { if (activeLessonId === lessonId) renderActiveLesson(); }, 200);
  }
}

// ---------------------------------------------------------
// แบบทดสอบ — ทำได้ไม่จำกัดจำนวนครั้ง ผ่านเกณฑ์ passScore จึงจะนับว่าเรียนจบบทนี้
// ---------------------------------------------------------
function renderQuiz(l, isDone) {
  const contentEl = document.getElementById("lessonContent");
  const questions = l.questions || [];
  const passScore = l.passScore != null ? l.passScore : 70;
  const idx = playerLessons.findIndex(x => x.id === l.id);
  const next = playerLessons[idx + 1];

  const qHtml = questions.map((q, qi) => `
    <div class="player-quiz-q" data-q="${qi}">
      <div style="font-weight:700;font-size:13.5px;margin-bottom:4px;">ข้อที่ ${qi + 1}. ${escapePlayerHtml(q.text || "")}</div>
      ${q.image && q.image.url ? `<img class="quiz-q-image" src="${q.image.url}" alt="${escapePlayerHtml(q.image.name || "")}" onerror="this.remove();">` : ""}
      ${(q.options || []).map((opt, oi) => {
        let cls = "";
        if (quizSubmitted) {
          if (oi === q.correct) cls = "correct";
          else if (quizPicked[qi] === oi) cls = "wrong";
        } else if (quizPicked[qi] === oi) cls = "picked";
        return `
        <label class="player-quiz-opt ${cls}">
          <input type="radio" name="q${qi}" ${quizPicked[qi] === oi ? "checked" : ""} ${quizSubmitted ? "disabled" : ""} onchange="pickQuizOption(${qi},${oi})">
          <span>${escapePlayerHtml(opt)}</span>
        </label>`;
      }).join("")}
    </div>`).join("");

  // ผลการทำแบบทดสอบ
  let resultHtml = "";
  let passed = false;
  if (quizSubmitted) {
    const g = gradeQuiz(l);
    passed = g.passed;
    resultHtml = `
      <div class="player-quiz-result ${passed ? "pass" : "fail"}" id="quizResult">
        <div class="pqr-top">
          <span class="pqr-ico"><i data-lucide="${passed ? "check" : "x"}" style="width:20px;height:20px"></i></span>
          <div>
            <div>${passed ? "ยินดีด้วย ผ่านแบบทดสอบ!" : "ยังไม่ผ่านเกณฑ์ — ลองอีกครั้งได้เลย"}</div>
            <div class="pqr-sub">ตอบถูก ${g.correctCount}/${g.total} ข้อ (${g.pct}%) · เกณฑ์ผ่าน ${passScore}%</div>
          </div>
        </div>
        ${passed
          ? (next
              ? `<div class="auto-advance" id="autoAdvance">
                   <div class="auto-advance-row"><span>กำลังไปบทถัดไปใน 3 วินาที…</span>
                     <button class="link-btn" onclick="cancelAutoAdvance(true)">อยู่หน้านี้ต่อ (ดูเฉลย)</button></div>
                   <div class="auto-advance-track"><div class="auto-advance-bar"></div></div>
                 </div>`
              : `<div class="pqr-sub">คุณเรียนครบทุกบทแล้ว กำลังสรุปผลการเรียน…</div>`)
          : `<div class="pqr-sub">ดูข้อที่ผิด (สีแดง) และเฉลย (สีเขียว) ด้านบน แล้วกด “ทำใหม่”</div>`}
      </div>`;
  }

  // แถบปุ่มท้ายบท
  const answered = Object.keys(quizPicked).length;
  let footerInner;
  if (!questions.length) {
    footerInner = `<div class="footer-left">${backBtnHtml(l)}</div>${isDone ? nextBtnHtml(l.id) : ""}`;
  } else if (!quizSubmitted) {
    footerInner = `
      <div class="footer-left">${backBtnHtml(l)}
        <span class="quiz-counter"><span id="quizCountTxt">ตอบแล้ว ${answered}/${questions.length} ข้อ</span>
          <span class="mini"><i id="quizCountBar" style="width:${Math.round(answered / questions.length * 100)}%"></i></span></span>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <button class="${isDone ? "btn-secondary" : "btn-next"}" ${isDone ? "" : 'id="ctaBtn"'} onclick="submitQuiz('${l.id}')">
          ${isDone ? `<i data-lucide="send" style="width:14px;height:14px"></i>ทำซ้ำและส่งคำตอบ`
                   : `<span>ส่งคำตอบ</span><i data-lucide="send" style="width:16px;height:16px;flex-shrink:0;"></i>`}
        </button>
        ${isDone ? nextBtnHtml(l.id) : ""}
      </div>`;
  } else if (passed) {
    footerInner = `<div class="footer-left">${backBtnHtml(l)}</div>${nextBtnHtml(l.id)}`;
  } else {
    footerInner = `
      <div class="footer-left">${backBtnHtml(l)}</div>
      <button class="btn-next" id="ctaBtn" onclick="retakeQuiz('${l.id}')">
        <span>ทำแบบทดสอบใหม่</span><i data-lucide="rotate-ccw" style="width:16px;height:16px;flex-shrink:0;"></i>
      </button>`;
  }

  contentEl.innerHTML = `
    ${lessonHeadHtml(l, isDone)}
    <div class="hint" style="margin-bottom:14px;">เกณฑ์ผ่าน ${passScore}% — ทำซ้ำได้ไม่จำกัดจำนวนครั้ง ผ่านแล้วระบบจะพาไปบทถัดไปให้เอง</div>
    ${!questions.length ? `<div class="empty-state">ยังไม่มีคำถามในแบบทดสอบนี้</div>` : qHtml}
    ${resultHtml}
    <div class="player-lesson-footer">${footerInner}</div>`;
  lucide.createIcons();
}

// เลือกคำตอบ — อัปเดตเฉพาะจุด ไม่วาดทั้งหน้าใหม่ (ไม่กระตุก ไม่เด้งตำแหน่งเลื่อน)
function pickQuizOption(qi, oi) {
  if (quizSubmitted) return;
  quizPicked[qi] = oi;
  const qEl = document.querySelector('.player-quiz-q[data-q="' + qi + '"]');
  if (qEl) {
    qEl.classList.remove("unanswered");
    qEl.querySelectorAll(".player-quiz-opt").forEach((lab, i) => lab.classList.toggle("picked", i === oi));
  }
  const l = playerLessons.find(x => x.id === activeLessonId);
  const total = (l && l.questions || []).length;
  const answered = Object.keys(quizPicked).length;
  const txt = document.getElementById("quizCountTxt"), bar = document.getElementById("quizCountBar");
  if (txt) txt.textContent = "ตอบแล้ว " + answered + "/" + total + " ข้อ";
  if (bar) bar.style.width = (total ? Math.round(answered / total * 100) : 0) + "%";
}

function gradeQuiz(l) {
  const questions = l.questions || [];
  let correctCount = 0;
  questions.forEach((q, qi) => { if (quizPicked[qi] === q.correct) correctCount++; });
  const total = questions.length;
  const pct = total ? Math.round((correctCount / total) * 100) : 0;
  const passScore = l.passScore != null ? l.passScore : 70;
  return { correctCount, total, pct, passed: pct >= passScore };
}

function submitQuiz(lessonId) {
  const l = playerLessons.find(x => x.id === lessonId);
  const questions = l.questions || [];
  const missing = questions.findIndex((q, qi) => quizPicked[qi] == null);
  if (missing !== -1) {
    // พาไปยังข้อแรกที่ยังไม่ได้ตอบ พร้อมเขย่าให้เห็นชัด
    const qEl = document.querySelector('.player-quiz-q[data-q="' + missing + '"]');
    if (qEl) {
      qEl.classList.remove("unanswered"); void qEl.offsetWidth; qEl.classList.add("unanswered");
      qEl.scrollIntoView({ behavior: window.NP_REDUCED_MOTION ? "auto" : "smooth", block: "center" });
    }
    showToast("ยังตอบไม่ครบ — เหลืออีก " + (questions.length - Object.keys(quizPicked).length) + " ข้อ", "error");
    return;
  }
  quizSubmitted = true;
  const { passed } = gradeQuiz(l);
  const idx = playerLessons.findIndex(x => x.id === lessonId);
  const next = playerLessons[idx + 1];
  // ผ่านแล้วบันทึกก่อนวาดผล เพื่อให้ปุ่มท้ายบท/ป้ายสถานะเป็นปัจจุบัน
  if (passed) markLessonComplete(lessonId, { silent: true, completeDelay: 1300 });
  renderQuiz(l, playerEnrollment.completedLessonIds.includes(l.id));
  requestAnimationFrame(() => {
    const r = document.getElementById("quizResult");
    if (r) r.scrollIntoView({ behavior: window.NP_REDUCED_MOTION ? "auto" : "smooth", block: "center" });
  });
  if (passed && next) startAutoAdvance(next.id, lessonId);
}

// นับถอยหลังแล้วไปบทถัดไปเอง (ยกเลิกได้ด้วยปุ่ม "อยู่หน้านี้ต่อ" หรือเมื่อผู้เรียนเปลี่ยนบทเอง)
function startAutoAdvance(nextId, fromId) {
  cancelAutoAdvance();
  autoTimer = setTimeout(() => {
    autoTimer = null;
    if (activeLessonId === fromId) selectLesson(nextId, { dir: "fwd" });
  }, AUTO_ADVANCE_MS);
}
function cancelAutoAdvance(byUser) {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  if (byUser) {
    const box = document.getElementById("autoAdvance");
    if (box) box.innerHTML = `<div class="pqr-sub">ดูเฉลยได้เต็มที่ พร้อมแล้วกด “ไปบทถัดไป” ด้านล่าง</div>`;
  }
}

function retakeQuiz(lessonId) {
  cancelAutoAdvance();
  quizPicked = {};
  quizSubmitted = false;
  const l = playerLessons.find(x => x.id === lessonId);
  renderQuiz(l, playerEnrollment.completedLessonIds.includes(l.id));
  scrollToPlayerTop();
}

// ---------------------------------------------------------
// บันทึกความคืบหน้าเข้า enrollments/{uid_courseId}
// อัปเดตหน้าจอทันที (optimistic) แล้วค่อยเขียนฐานข้อมูล — ถ้าเขียนไม่สำเร็จจะย้อนสถานะกลับ
// opts: { silent, completeDelay }  completeDelay = หน่วงก่อนเปิด popup เรียนจบ (มิลลิวินาที)
// ---------------------------------------------------------
function markLessonComplete(lessonId, opts) {
  opts = opts || {};
  if (playerEnrollment.completedLessonIds.includes(lessonId)) return Promise.resolve(false);

  const prev = {
    ids: playerEnrollment.completedLessonIds.slice(),
    status: playerEnrollment.status,
    progress: playerEnrollment.progress
  };

  playerEnrollment.completedLessonIds.push(lessonId);
  justCompleted.add(lessonId);

  const total = playerLessons.length;
  const done = validDoneCount();
  const progress = total ? Math.round((done / total) * 100) : 0;
  const nowCompleted = total > 0 && done >= total;
  const wasCompleted = prev.status === "completed"; // เรียนจบแล้วไม่ถอยกลับ แม้ผู้สอนเพิ่มบทใหม่

  const update = {
    completedLessonIds: playerEnrollment.completedLessonIds,
    progress: (wasCompleted || nowCompleted) ? 100 : progress,
    status: (wasCompleted || nowCompleted) ? "completed" : "in_progress"
  };
  if (nowCompleted && prev.status !== "completed") {
    update.completedAt = firebase.firestore.FieldValue.serverTimestamp();
  }

  // ── อัปเดตหน้าจอทันที ──
  playerEnrollment.status = update.status;
  playerEnrollment.progress = update.progress;
  updateProgressUI();
  renderLessonNav();
  if (!opts.silent) showToast("บันทึกความคืบหน้าเรียบร้อย", "success");
  if (nowCompleted && prev.status !== "completed") openCompleteModal(opts.completeDelay || 450);

  // ── บันทึกเบื้องหลัง ──
  return db.collection("enrollments").doc(playerEnrollId).set(update, { merge: true }).then(() => {
    setTimeout(() => justCompleted.delete(lessonId), 1500);
    return true;
  }).catch(err => {
    console.error(err);
    playerEnrollment.completedLessonIds = prev.ids;
    playerEnrollment.status = prev.status;
    playerEnrollment.progress = prev.progress;
    justCompleted.delete(lessonId);
    closeCompleteModal();
    updateProgressUI();
    renderLessonNav();
    showToast("บันทึกความคืบหน้าไม่สำเร็จ: " + (err.message || err) + " — กรุณาลองอีกครั้ง", "error");
    // ถ้าตอนนี้อยู่บทที่ยังไม่ปลดล็อก (เพราะบทก่อนหน้าไม่ถูกบันทึก) ให้กลับไปบทที่พลาด
    const ai = playerLessons.findIndex(x => x.id === activeLessonId);
    if (ai > -1 && !isLessonUnlocked(ai)) selectLesson(lessonId, { dir: "back" });
    else if (activeLessonId === lessonId) renderActiveLesson();
    return false;
  });
}

// ---------------------------------------------------------
// popup เรียนจบหลักสูตร + เกียรติบัตร
// เกียรติบัตรออกโดย Cloud Function หลังสถานะเป็น completed (ปกติไม่กี่วินาที) — popup รอแล้วเปลี่ยนปุ่มให้เอง
// ---------------------------------------------------------
let doneModal = null;
let certClaimTried = false;
let certWaitTimer = null;

function openCompleteModal(delay) {
  setTimeout(() => {
    if (doneModal || playerDeleted || playerEnrollment.status !== "completed") return;
    const certOn = courseCertEnabled();
    const colors = ["#2f7df6", "#1c9a5b", "#ffb92a", "#e85d75", "#7440d8", "#18b7c9"];
    let confetti = "";
    if (!window.NP_REDUCED_MOTION) {
      for (let i = 0; i < 26; i++) {
        confetti += `<i style="left:${Math.round(Math.random() * 100)}%;background:${colors[i % colors.length]};animation-delay:${(Math.random() * 0.5).toFixed(2)}s;animation-duration:${(1.5 + Math.random() * 0.9).toFixed(2)}s"></i>`;
      }
    }
    const html = `
      <button class="np-modal-close" data-close aria-label="ปิด" style="position:absolute;top:14px;right:14px;z-index:2;"><i data-lucide="x" style="width:18px;height:18px"></i></button>
      <div class="done-hero">
        <div class="done-confetti">${confetti}</div>
        <div class="done-badge"><i data-lucide="award" style="width:44px;height:44px"></i></div>
        <h3 class="done-title">ยินดีด้วย! คุณเรียนจบหลักสูตรแล้ว</h3>
        <div class="done-course">${escapePlayerHtml(playerCourse.title || "")}</div>
      </div>
      <div class="np-modal-actions" style="flex-direction:column;align-items:stretch;padding-top:22px;">
        ${certOn ? `<button class="btn-primary" id="doneCertBtn" data-autofocus disabled><span class="done-cert-wait" style="color:#fff"><span class="spinner-sm" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>กำลังออกเกียรติบัตร...</span></button>` : ""}
        <a class="btn-secondary" href="my-courses.html"><i data-lucide="graduation-cap" style="width:15px;height:15px"></i>ไปที่การอบรมของฉัน</a>
        <button class="btn-ghost" data-close style="justify-content:center;">ทบทวนบทเรียนต่อ</button>
      </div>`;
    doneModal = npCreateModal(html, "done-modal", "เรียนจบหลักสูตร", () => { doneModal = null; clearTimeout(certWaitTimer); });
    doneModal.modal.style.position = "relative";
    refreshDoneCertBtn();
    if (certOn && !playerEnrollment.certificateUrl) {
      // ถ้ารอนานเกินไป ลองขอออกเกียรติบัตรเองหนึ่งครั้ง (กรณี trigger ตกหล่น)
      certWaitTimer = setTimeout(claimCertFallback, 9000);
    }
  }, delay || 0);
}

function closeCompleteModal() { if (doneModal) doneModal.close(); }

function refreshDoneCertBtn() {
  const btn = document.getElementById("doneCertBtn");
  if (!btn || !doneModal) return;
  if (playerEnrollment.certificateUrl) {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="award" style="width:16px;height:16px"></i><span>ดูเกียรติบัตร / ดาวน์โหลด</span>`;
    btn.onclick = () => viewCertificate();
    lucide.createIcons();
  }
}

function claimCertFallback() {
  if (certClaimTried || playerEnrollment.certificateUrl || !doneModal) return;
  certClaimTried = true;
  firebase.app().functions("us-east1").httpsCallable("claimCertificate")({ enrollId: playerEnrollId }).then(res => {
    playerEnrollment.certificateNo = res.data.certificateNo;
    playerEnrollment.certificateUrl = res.data.certificateUrl;
    refreshDoneCertBtn();
    updateProgressUI();
  }).catch(err => {
    console.error(err);
    const btn = document.getElementById("doneCertBtn");
    if (btn) { btn.disabled = true; btn.innerHTML = `<span>เกียรติบัตรยังไม่พร้อม — ดูได้ที่ “การอบรมของฉัน” ภายหลัง</span>`; }
  });
}

// เปิดเกียรติบัตรเป็น popup (มีปุ่มดาวน์โหลด)
function viewCertificate() {
  if (playerEnrollment.certificateUrl) {
    openCertificate(playerEnrollment.certificateUrl, { title: playerCourse.title });
  } else {
    openCompleteModal(0);
  }
}

// ---------------------------------------------------------
// อัปเดตสด: ผู้สอน/เจ้าหน้าที่แก้ไข เพิ่ม ลบเนื้อหา หรือลบหลักสูตรขณะผู้เรียนเปิดหน้านี้อยู่
// ---------------------------------------------------------
let playerUnsubs = [];
let lessonSig = "";
let playerDeleted = false;
let reconcileBusy = false;

// จำนวนบทที่เรียนแล้ว โดยนับเฉพาะบทที่ยังมีอยู่ (บทที่ถูกลบไปแล้วไม่นับ กันเปอร์เซ็นต์เกิน 100)
function validDoneCount() {
  const ids = new Set(playerLessons.map(l => l.id));
  return (playerEnrollment.completedLessonIds || []).filter(id => ids.has(id)).length;
}

function watchLive() {
  lessonSig = JSON.stringify(playerLessons);
  const cref = db.collection("courses").doc(playerCourseId);

  playerUnsubs.push(cref.onSnapshot(snap => {
    if (!snap.exists) { handleCourseDeleted(); return; }
    const oldChapters = JSON.stringify(courseChapters());
    playerCourse = { id: snap.id, ...snap.data() };
    renderHeader(); // ชื่อ/คำอธิบาย/รูปปกใหม่
    if (JSON.stringify(courseChapters()) !== oldChapters) { // ผู้สอนแก้บท
      playerLessons = arrangeLessons(playerLessons, courseChapters());
      lessonSig = JSON.stringify(playerLessons);
      updateProgressUI();
      renderLessonNav();
      renderActiveLesson();
    }
  }, err => console.error(err)));

  // เกียรติบัตรที่ระบบออกให้หลังเรียนจบ → อัปเดตปุ่มใน popup/แถบความคืบหน้า
  playerUnsubs.push(db.collection("enrollments").doc(playerEnrollId).onSnapshot(snap => {
    if (!snap.exists || playerDeleted) return;
    const d = snap.data();
    if (d.certificateUrl && d.certificateUrl !== playerEnrollment.certificateUrl) {
      playerEnrollment.certificateNo = d.certificateNo;
      playerEnrollment.certificateUrl = d.certificateUrl;
      refreshDoneCertBtn();
      updateProgressUI();
    }
  }, () => {}));

  playerUnsubs.push(cref.collection("lessons").orderBy("order", "asc").onSnapshot(snap => {
    if (playerDeleted) return;
    const next = arrangeLessons(snap.docs.map(d => ({ id: d.id, ...d.data() })), courseChapters());
    const sig = JSON.stringify(next);
    if (sig === lessonSig) return; // ไม่มีอะไรเปลี่ยน (รวมถึงครั้งแรกที่ listener เพิ่งเริ่ม)

    const prevActive = playerLessons.find(l => l.id === activeLessonId);
    const prevActiveSig = prevActive ? JSON.stringify(prevActive) : null;
    lessonSig = sig;
    playerLessons = next;
    showToast("เนื้อหาหลักสูตรมีการอัปเดต");

    if (!playerLessons.length) {
      activeLessonId = null;
      renderLessonNav();
      updateProgressUI();
      document.getElementById("lessonContent").innerHTML = `<div class="empty-state">
        <i data-lucide="layers" style="width:30px;height:30px;color:var(--text3)"></i>
        <div style="margin-top:8px;">หลักสูตรนี้ยังไม่มีเนื้อหา กรุณาตรวจสอบใหม่ภายหลัง</div></div>`;
      lucide.createIcons();
      return;
    }

    const nowActive = playerLessons.find(l => l.id === activeLessonId);
    if (!nowActive) {
      // บทที่เปิดอยู่ถูกลบ → ไปบทแรกที่ยังไม่เรียน (หรือบทแรกถ้าเรียนครบแล้ว)
      const target = playerLessons.find(l => !playerEnrollment.completedLessonIds.includes(l.id)) || playerLessons[0];
      selectLesson(target.id, { instant: true });
    } else {
      renderLessonNav();
      updateProgressUI();
      if (JSON.stringify(nowActive) !== prevActiveSig) selectLesson(activeLessonId, { instant: true }); // บทที่เปิดอยู่ถูกแก้ → แสดงฉบับล่าสุด
    }
    lucide.createIcons();
    reconcileCompletion();
  }, err => console.error(err)));

  window.addEventListener("pagehide", () => { playerUnsubs.forEach(u => u()); playerUnsubs = []; });
}

function handleCourseDeleted() {
  if (playerDeleted) return;
  playerDeleted = true;
  playerUnsubs.forEach(u => u());
  playerUnsubs = [];
  showToast("หลักสูตรนี้ถูกลบออกจากระบบแล้ว", "error");
  setTimeout(() => { window.location.href = "my-courses.html"; }, 1500);
}

// ถ้าเรียนครบทุกบทตามเนื้อหาปัจจุบันแล้ว แต่สถานะยังไม่ใช่ "เรียนจบ" (เช่นผู้สอนลบบทที่ยังไม่ได้เรียน)
// ให้บันทึกว่าเรียนจบ เพื่อให้ระบบออกเกียรติบัตรได้
function reconcileCompletion() {
  if (reconcileBusy || playerDeleted) return;
  const total = playerLessons.length;
  if (!(total > 0 && validDoneCount() >= total && playerEnrollment.status !== "completed")) return;
  reconcileBusy = true;
  db.collection("enrollments").doc(playerEnrollId).set({
    status: "completed",
    progress: 100,
    completedAt: firebase.firestore.FieldValue.serverTimestamp()
  }, { merge: true }).then(() => {
    playerEnrollment.status = "completed";
    updateProgressUI();
    openCompleteModal(300);
  }).catch(err => console.error(err)).finally(() => { reconcileBusy = false; });
}
