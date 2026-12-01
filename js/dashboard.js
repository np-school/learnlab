document.getElementById("inProgressList").innerHTML = npSkeleton.rows(2);

guardPage(["user"], (user, profile) => {
  renderShell("user", "dashboard.html", profile);

  document.getElementById("profileCard").innerHTML = `
    <img class="profile-avatar" src="${profile.photoURL || ""}" alt="">
    <div>
      <div class="profile-name">สวัสดี, ${profile.name || user.displayName || ""}</div>
      <div class="profile-meta">${profile.organization || ""}${profile.position ? " · " + profile.position : ""}</div>
    </div>`;

  // หลักสูตรเปิดรับสมัครทั้งหมด (อัปเดตสดเมื่อมีการเพิ่ม/ลบ/ซ่อนหลักสูตร)
  db.collection("courses").where("status", "==", "published").onSnapshot(snap => {
    document.getElementById("statAvailable").textContent = snap.size;
  }, () => {});

  // หลักสูตรที่ผู้ใช้สมัครอยู่ (เรียลไทม์: หลักสูตรถูกลบ/แก้ไข/เรียนเพิ่ม จะอัปเดตเอง)
  watchMyEnrollments(user.uid, items => {
    const done = items.filter(x => x.isDone).length;
    const inProgress = items.filter(x => !x.isDone);
    document.getElementById("statEnrolled").textContent = items.length;
    document.getElementById("statDone").textContent = done;

    const listEl = document.getElementById("inProgressList");
    const emptyEl = document.getElementById("inProgressEmpty");
    if (inProgress.length === 0) {
      listEl.innerHTML = "";
      emptyEl.style.display = "flex";
    } else {
      emptyEl.style.display = "none";
      listEl.innerHTML = inProgress.slice(0, 6).map(d => `
        <div class="course-row">
          <div class="course-row-icon"><i data-lucide="book-open" style="width:18px;height:18px"></i></div>
          <div class="course-row-body">
            <div class="course-row-title">${d.courseTitle || "หลักสูตร"}</div>
            <div class="course-row-sub">ความคืบหน้า ${d.progress || 0}%</div>
          </div>
          <div class="course-row-progress">
            <div class="progress-track"><div class="progress-fill" style="width:${d.progress || 0}%"></div></div>
            <div class="pct">${d.progress || 0}%</div>
          </div>
        </div>`).join("");
      lucide.createIcons();
      npStagger(listEl);
    }
  }, err => {
    console.error(err);
    document.getElementById("inProgressList").innerHTML = "";
    document.getElementById("inProgressEmpty").style.display = "flex";
  });

  lucide.createIcons();
});
