let allAdminCourses = [];

function escapeHtml(s) {
  return (s == null ? "" : String(s)).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

guardPage(["staff"], (user, profile) => {
  renderShell("staff", "admin-courses.html", profile);

  Promise.all([
    db.collection("courses").get(),
    db.collection("enrollments").get()
  ]).then(([courseSnap, enrollSnap]) => {
    const countByCourse = {};
    enrollSnap.forEach(doc => {
      const cid = doc.data().courseId;
      countByCourse[cid] = (countByCourse[cid] || 0) + 1;
    });
    allAdminCourses = courseSnap.docs.map(doc => ({ id: doc.id, enrollCount: countByCourse[doc.id] || 0, ...doc.data() }));
    document.getElementById("courseCount").textContent = "(" + allAdminCourses.length + ")";
    renderCourseTable();
  }).catch(err => {
    console.error(err);
    document.getElementById("courseEmpty").style.display = "flex";
  });
});

function renderCourseTable() {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const bodyEl = document.getElementById("courseBody");
  const emptyEl = document.getElementById("courseEmpty");
  const items = allAdminCourses.filter(c =>
    !q || (c.title || "").toLowerCase().includes(q) || (c.ownerName || "").toLowerCase().includes(q)
  );

  if (items.length === 0) {
    bodyEl.innerHTML = "";
    emptyEl.style.display = "flex";
    return;
  }
  emptyEl.style.display = "none";

  const statusBadge = { published: '<span class="badge green">เปิดใช้งาน</span>', draft: '<span class="badge gray">ฉบับร่าง</span>' };

  bodyEl.innerHTML = items.map(c => `
    <tr>
      <td><b>${escapeHtml(c.title) || "-"}</b></td>
      <td>${escapeHtml(c.category) || "-"}</td>
      <td>${escapeHtml(c.ownerName) || "-"}</td>
      <td>${statusBadge[c.status] || statusBadge.draft}</td>
      <td><a href="admin-enrollments.html?id=${c.id}" title="ดูรายชื่อผู้ลงทะเบียน" style="font-weight:800;color:var(--accent-dark);text-decoration:none;">${c.enrollCount}</a></td>
      <td style="text-align:left;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <a class="btn-secondary" href="course-manage.html?id=${c.id}">
            <i data-lucide="settings-2" style="width:14px;height:14px"></i>แก้ไข
          </a>
          <a class="btn-secondary" href="admin-enrollments.html?id=${c.id}">
            <i data-lucide="users" style="width:14px;height:14px"></i>ผู้ลงทะเบียน
          </a>
          <button class="btn-secondary" onclick="toggleStatus('${c.id}','${c.status}')">
            <i data-lucide="${c.status === "published" ? "eye-off" : "eye"}" style="width:14px;height:14px"></i>
            ${c.status === "published" ? "ซ่อน" : "เผยแพร่"}
          </button>
          <button class="icon-btn danger" title="ลบหลักสูตร" onclick="askDeleteCourse('${c.id}')">
            <i data-lucide="trash-2" style="width:15px;height:15px"></i>
          </button>
        </div>
      </td>
    </tr>`).join("");
  lucide.createIcons();
}

function toggleStatus(courseId, currentStatus) {
  const newStatus = currentStatus === "published" ? "draft" : "published";
  db.collection("courses").doc(courseId).update({ status: newStatus }).then(() => {
    const c = allAdminCourses.find(x => x.id === courseId);
    if (c) c.status = newStatus;
    showToast("เปลี่ยนสถานะหลักสูตรเรียบร้อย", "success");
    renderCourseTable();
  }).catch(err => showToast("เปลี่ยนสถานะไม่สำเร็จ: " + err.message, "error"));
}

// ลบหลักสูตร — เปิดหน้าต่างยืนยัน (shared/course-delete.js) แล้วเอาแถวนั้นออกจากตารางเมื่อสำเร็จ
function askDeleteCourse(courseId) {
  const c = allAdminCourses.find(x => x.id === courseId);
  if (!c) return;
  openDeleteCourse({ id: c.id, title: c.title, enrollCount: c.enrollCount }, () => {
    allAdminCourses = allAdminCourses.filter(x => x.id !== courseId);
    document.getElementById("courseCount").textContent = "(" + allAdminCourses.length + ")";
    renderCourseTable();
  });
}
