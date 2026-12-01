// =========================================================
// NP-LearnLab — เจ้าหน้าที่: ดูผู้ลงทะเบียนของหลักสูตร + เกียรติบัตร
// เปิดจาก admin-courses.html → admin-enrollments.html?id={courseId}
// อ่านจาก: enrollments (where courseId), users, courses/{id}/lessons
// (firestore.rules อนุญาตให้ staff อ่านทั้งหมดนี้อยู่แล้ว ไม่ต้องแก้ rules)
// =========================================================

let enrollees = [];        // ผู้ลงทะเบียนทั้งหมดของหลักสูตรนี้ (รวมข้อมูลโปรไฟล์ผู้ใช้แล้ว)
let courseData = null;
let lessonIds = null;      // id บทเรียนปัจจุบัน (นับเฉพาะบทที่ยังมีอยู่)
let lessonTotal = 0;       // จำนวนบทเรียนทั้งหมด (ใช้แสดง "เรียนแล้ว x/y บท")
let loadedCourseId = null;

guardPage(["staff"], (user, profile) => {
  renderShell("staff", "admin-courses.html", profile);

  const courseId = new URLSearchParams(window.location.search).get("id");
  if (!courseId) { showLoadError("ไม่พบรหัสหลักสูตรในลิงก์"); return; }
  if (loadedCourseId === courseId) return;
  loadedCourseId = courseId;
  loadEnrollees(courseId);
});

function escapeHtml(s) {
  return (s == null ? "" : String(s)).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtDate(ts, withTime) {
  if (!ts || !ts.toDate) return "-";
  const d = ts.toDate();
  return withTime
    ? d.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })
    : d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
}

function showLoadError(msg) {
  document.getElementById("pageSub").textContent = msg;
  document.getElementById("enrolleeBody").innerHTML = "";
  const empty = document.getElementById("enrolleeEmpty");
  empty.querySelector("div").textContent = msg;
  empty.style.display = "flex";
  lucide.createIcons();
}

// ดึงโปรไฟล์ผู้ใช้ทีละไม่เกิน 10 uid ต่อคำสั่ง (ข้อจำกัดของ "in" query)
async function fetchUsers(uids) {
  const map = {};
  const chunks = [];
  for (let i = 0; i < uids.length; i += 10) chunks.push(uids.slice(i, i + 10));
  const snaps = await Promise.all(chunks.map(ch =>
    db.collection("users").where(firebase.firestore.FieldPath.documentId(), "in", ch).get()
  ));
  snaps.forEach(s => s.forEach(d => { map[d.id] = d.data(); }));
  return map;
}

async function loadEnrollees(courseId) {
  try {
    const courseRef = db.collection("courses").doc(courseId);
    const [courseSnap, enrollSnap, lessonSnap] = await Promise.all([
      courseRef.get(),
      db.collection("enrollments").where("courseId", "==", courseId).get(),
      courseRef.collection("lessons").get().catch(() => null)
    ]);
    if (!courseSnap.exists) { showLoadError("ไม่พบหลักสูตรนี้ (อาจถูกลบไปแล้ว)"); return; }

    courseData = courseSnap.data();
    lessonTotal = lessonSnap ? lessonSnap.size : 0;
    lessonIds = lessonSnap ? lessonSnap.docs.map(d => d.id) : null;

    const uids = [...new Set(enrollSnap.docs.map(d => d.data().uid).filter(Boolean))];
    const users = await fetchUsers(uids);

    enrollees = enrollSnap.docs.map(d => {
      const e = d.data();
      const u = users[e.uid] || {};
      const completedIds = Array.isArray(e.completedLessonIds) ? e.completedLessonIds : [];
      const doneValid = lessonIds ? completedIds.filter(id => lessonIds.includes(id)).length : completedIds.length;
      const isDone = e.status === "completed";
      return {
        id: d.id,
        uid: e.uid,
        name: u.name || u.email || "(ไม่พบข้อมูลผู้ใช้)",
        email: u.email || "",
        org: u.organization || "",
        position: u.position || "",
        phone: u.phone || "",
        photo: u.photoURL || "",
        status: isDone ? "completed" : "in_progress",
        progress: isDone ? 100 : (lessonTotal ? Math.round(doneValid / lessonTotal * 100) : (e.progress || 0)),
        doneCount: doneValid,
        enrolledAt: e.enrolledAt || null,
        completedAt: e.completedAt || null,
        certificateNo: e.certificateNo || ""
      };
    }).sort((a, b) => {
      const ta = a.enrolledAt && a.enrolledAt.toMillis ? a.enrolledAt.toMillis() : 0;
      const tb = b.enrolledAt && b.enrolledAt.toMillis ? b.enrolledAt.toMillis() : 0;
      return tb - ta; // สมัครล่าสุดอยู่บนสุด
    });

    document.getElementById("pageTitle").textContent = courseData.title || "ผู้ลงทะเบียนหลักสูตร";
    document.getElementById("pageSub").textContent =
      [courseData.code ? "รหัส " + courseData.code : "", courseData.ownerName ? "ผู้สร้าง " + courseData.ownerName : ""]
        .filter(Boolean).join(" · ") || "รายชื่อผู้ลงทะเบียนและเกียรติบัตร";

    document.getElementById("statTotal").textContent = enrollees.length;
    document.getElementById("statProgress").textContent = enrollees.filter(e => e.status !== "completed").length;
    document.getElementById("statDone").textContent = enrollees.filter(e => e.status === "completed").length;
    document.getElementById("statCert").textContent = enrollees.filter(e => e.certificateNo).length;

    renderEnrollees();
  } catch (err) {
    console.error(err);
    showLoadError("โหลดข้อมูลไม่สำเร็จ: " + err.message);
  }
}

function getFiltered() {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const st = document.getElementById("statusFilter").value;
  return enrollees.filter(e =>
    (st === "all" || e.status === st) &&
    (!q || [e.name, e.email, e.org, e.position].some(v => (v || "").toLowerCase().includes(q)))
  );
}

function certUrl(e) {
  return e.certificateNo ? "certificate.html?no=" + encodeURIComponent(e.certificateNo) : "";
}

function progressText(e) {
  return lessonTotal ? `${e.progress}% (เรียนแล้ว ${e.doneCount}/${lessonTotal} บท)` : `${e.progress}%`;
}

function avatarHtml(e, size) {
  const initial = escapeHtml((e.name || "?").trim().charAt(0).toUpperCase());
  return e.photo
    ? `<img class="av" style="width:${size}px;height:${size}px" src="${escapeHtml(e.photo)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="av av-ph" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${initial}</span>`;
}

function renderEnrollees() {
  const bodyEl = document.getElementById("enrolleeBody");
  const emptyEl = document.getElementById("enrolleeEmpty");
  const items = getFiltered();

  if (items.length === 0) {
    bodyEl.innerHTML = "";
    emptyEl.querySelector("div").textContent = enrollees.length ? "ไม่พบผู้ลงทะเบียนที่ตรงกับเงื่อนไข" : "ยังไม่มีผู้ลงทะเบียนหลักสูตรนี้";
    emptyEl.style.display = "flex";
    lucide.createIcons();
    return;
  }
  emptyEl.style.display = "none";

  bodyEl.innerHTML = items.map(e => {
    const done = e.status === "completed";
    const sub = [e.org, e.position].filter(Boolean).join(" · ") || "-";
    let certCell;
    if (e.certificateNo) {
      certCell = `<a class="btn-secondary" href="${certUrl(e)}" target="_blank" rel="noopener"><i data-lucide="award" style="width:14px;height:14px"></i>ดูเกียรติบัตร</a>
                  <div class="hint" style="margin-top:4px;">${escapeHtml(e.certificateNo)}</div>`;
    } else if (done) {
      certCell = '<span class="badge gray">ยังไม่ได้ออก</span>';
    } else {
      certCell = '<span class="hint">—</span>';
    }
    return `
    <tr>
      <td>
        <div class="user-cell">
          ${avatarHtml(e, 34)}
          <div><b>${escapeHtml(e.name)}</b><div class="hint">${escapeHtml(e.email) || "-"}</div></div>
        </div>
      </td>
      <td>${escapeHtml(sub)}</td>
      <td style="white-space:nowrap;">${fmtDate(e.enrolledAt)}</td>
      <td class="prog-cell">
        <div class="progress-track"><div class="progress-fill" style="width:${e.progress}%"></div></div>
        <div class="hint" style="margin-top:4px;">${escapeHtml(progressText(e))}</div>
      </td>
      <td>${done ? '<span class="badge green">เรียนจบ</span>' : '<span class="badge amber">กำลังเรียน</span>'}</td>
      <td>${certCell}</td>
      <td style="text-align:left;">
        <button class="btn-secondary" onclick="openEnrollee('${e.id}')"><i data-lucide="user-round-search" style="width:14px;height:14px"></i>รายละเอียด</button>
      </td>
    </tr>`;
  }).join("");
  lucide.createIcons();
}

// ---------------------------------------------------------
// หน้าต่างรายละเอียดผู้ลงทะเบียน
// ---------------------------------------------------------
function openEnrollee(id) {
  const e = enrollees.find(x => x.id === id);
  if (!e) return;
  const done = e.status === "completed";
  const rows = [
    ["อีเมล", e.email],
    ["หน่วยงาน", e.org],
    ["ตำแหน่ง", e.position],
    ["โทรศัพท์", e.phone],
    ["สมัครเมื่อ", fmtDate(e.enrolledAt, true)],
    ["สถานะ", done ? "เรียนจบแล้ว" : "กำลังเรียน"],
    ["ความคืบหน้า", progressText(e)],
    ["เรียนจบเมื่อ", done ? fmtDate(e.completedAt, true) : "-"],
    ["เลขที่เกียรติบัตร", e.certificateNo || (done ? "ยังไม่ได้ออก" : "-")]
  ];

  document.getElementById("enrolleeDetail").innerHTML = `
    <div class="detail-head">${avatarHtml(e, 52)}<div><div class="detail-name">${escapeHtml(e.name)}</div><div class="hint">${escapeHtml(courseData && courseData.title || "")}</div></div></div>
    <dl class="detail-grid">
      ${rows.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v) || "-"}</dd>`).join("")}
    </dl>`;

  const certBtn = document.getElementById("detailCertBtn");
  if (e.certificateNo) { certBtn.href = certUrl(e); certBtn.style.display = "inline-flex"; }
  else { certBtn.removeAttribute("href"); certBtn.style.display = "none"; }

  document.getElementById("enrolleeModal").classList.add("open");
  lucide.createIcons();
}
function closeEnrolleeModal() {
  document.getElementById("enrolleeModal").classList.remove("open");
}
document.addEventListener("keydown", ev => { if (ev.key === "Escape") closeEnrolleeModal(); });

// ---------------------------------------------------------
// ส่งออก CSV (ตามผลค้นหา/ตัวกรองที่แสดงอยู่) — ใส่ BOM ให้ Excel อ่านภาษาไทยถูก
// ---------------------------------------------------------
function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // กัน CSV injection เมื่อเปิดใน Excel
  return '"' + s.replace(/"/g, '""') + '"';
}

function exportCsv() {
  const items = getFiltered();
  if (!items.length) { showToast("ไม่มีข้อมูลให้ส่งออก", "error"); return; }

  const head = ["ชื่อ-สกุล", "อีเมล", "หน่วยงาน", "ตำแหน่ง", "โทรศัพท์", "วันที่สมัคร", "ความคืบหน้า (%)", "สถานะ", "วันที่เรียนจบ", "เลขที่เกียรติบัตร", "ลิงก์เกียรติบัตร"];
  const rows = items.map(e => [
    e.name, e.email, e.org, e.position,
    e.phone ? "\t" + e.phone : "", // นำหน้าด้วย tab ให้ Excel ไม่ตัดเลข 0 หน้าเบอร์โทร
    fmtDate(e.enrolledAt, true), e.progress,
    e.status === "completed" ? "เรียนจบ" : "กำลังเรียน",
    e.status === "completed" ? fmtDate(e.completedAt, true) : "",
    e.certificateNo,
    e.certificateNo ? new URL(certUrl(e), window.location.href).href : ""
  ]);

  const csv = "\uFEFF" + [head, ...rows].map(r => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const safeTitle = ((courseData && courseData.title) || "หลักสูตร").replace(/[\\/:*?"<>|]/g, "-").slice(0, 60);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ผู้ลงทะเบียน-${safeTitle}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
