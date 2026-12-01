const ownedCourses = {}; // id -> { id, title } ใช้ตอนกดลบ

guardPage(["instructor"], (user, profile) => {
  renderShell("instructor", "instructor-courses.html", profile);

  db.collection("courses").where("ownerUid", "==", user.uid).get().then(snap => {
    const gridEl = document.getElementById("ownedGrid");
    const emptyEl = document.getElementById("ownedEmpty");
    if (snap.empty) { emptyEl.style.display = "flex"; return; }

    const statusBadge = { published: '<span class="badge green">เปิดใช้งาน</span>', draft: '<span class="badge gray">ฉบับร่าง</span>' };

    gridEl.innerHTML = snap.docs.map(doc => {
      const c = doc.data();
      ownedCourses[doc.id] = { id: doc.id, title: c.title };
      return `
      <div class="course-card" id="oc_${doc.id}">
        ${courseCoverHtml(c)}
        <div class="course-body">
          <div class="course-cat">${c.category || "หลักสูตรอบรม"}</div>
          <div class="course-title">${c.title || "ไม่มีชื่อหลักสูตร"}</div>
          <div class="course-desc">${c.description || "ยังไม่มีคำอธิบายหลักสูตร"}</div>
          <div class="course-footer">
            ${statusBadge[c.status] || statusBadge.draft}
            <div style="display:flex;gap:6px;align-items:center;">
              <button type="button" class="icon-btn danger" title="ลบหลักสูตร" onclick="askDeleteOwnedCourse('${doc.id}')"><i data-lucide="trash-2" style="width:15px;height:15px"></i></button>
              <a class="btn-secondary" href="course-manage.html?id=${doc.id}"><i data-lucide="settings-2" style="width:14px;height:14px"></i>จัดการ</a>
            </div>
          </div>
        </div>
      </div>`;
    }).join("");
    lucide.createIcons();
  }).catch(err => {
    console.error(err);
    document.getElementById("ownedEmpty").style.display = "flex";
  });
});

// ลบหลักสูตรของตัวเอง — เปิดหน้าต่างยืนยัน แล้วเอาการ์ดออกเมื่อสำเร็จ
function askDeleteOwnedCourse(courseId) {
  const c = ownedCourses[courseId];
  if (!c) return;
  openDeleteCourse(c, () => {
    const el = document.getElementById("oc_" + courseId);
    if (el) el.remove();
    delete ownedCourses[courseId];
    if (!Object.keys(ownedCourses).length) document.getElementById("ownedEmpty").style.display = "flex";
  });
}
