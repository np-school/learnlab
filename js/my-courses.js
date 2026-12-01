let allEnrollments = [];
let currentFilter = "all";

// โครงเปล่าระหว่างรอข้อมูล
document.getElementById("mcList").innerHTML = npSkeleton.rows(3);

let stopWatch = null;
let knownIds = null; // id การสมัครที่เห็นครั้งก่อน ใช้ตรวจว่ามีหลักสูตรถูกลบ

guardPage(["user"], (user, profile) => {
  renderShell("user", "my-courses.html", profile);

  // ติดตามแบบเรียลไทม์: หลักสูตรถูกลบ → หายจากรายการทันที / ผู้สอนแก้ไขหรือเพิ่มเนื้อหา → อัปเดตทันที
  stopWatch = watchMyEnrollments(user.uid, items => {
    if (knownIds) {
      allEnrollments.filter(o => !items.some(n => n.id === o.id))
        .forEach(o => showToast("หลักสูตร “" + (o.courseTitle || "ที่เรียนอยู่") + "” ถูกลบออกจากระบบแล้ว"));
    }
    knownIds = new Set(items.map(i => i.id));
    allEnrollments = items;
    renderList();
  }, err => {
    console.error(err);
    document.getElementById("mcList").innerHTML = "";
    document.getElementById("mcEmpty").style.display = "flex";
  });
});

function setFilter(f) {
  currentFilter = f;
  document.querySelectorAll(".filter-tabs button").forEach(b => b.classList.toggle("active", b.dataset.filter === f));
  renderList(true);
}

function renderList(animate) {
  const listEl = document.getElementById("mcList");
  const emptyEl = document.getElementById("mcEmpty");
  const items = allEnrollments.filter(e => currentFilter === "all" || e.status === currentFilter);

  if (items.length === 0) {
    listEl.innerHTML = "";
    emptyEl.style.display = "flex";
    return;
  }
  emptyEl.style.display = "none";
  const total = e => e.totalLessons || 0;

  listEl.innerHTML = items.map(e => {
    const done = e.status === "completed";
    const course = e.course; // ข้อมูลหลักสูตรล่าสุดจากฐานข้อมูล
    const coverIcon = course && course.coverUrl
      ? `<img src="${course.coverUrl}" alt="">`
      : `<i data-lucide="${done ? "award" : "book-open"}" style="width:22px;height:22px"></i>`;
    return `
    <div class="mc-card">
      <div class="mc-icon">${coverIcon}</div>
      <div class="mc-body">
        <div class="mc-title">${e.courseTitle || "หลักสูตร"}</div>
        <div class="mc-sub">${done ? "เรียนจบแล้ว" : "กำลังเรียน"}${total(e) ? " · เรียนแล้ว " + (e.doneLessons || 0) + "/" + total(e) + " บท" : ""}${e.newLessons ? " · มีบทเรียนใหม่ " + e.newLessons + " บท" : ""}${e.enrolledAt && e.enrolledAt.toDate ? " · สมัครเมื่อ " + e.enrolledAt.toDate().toLocaleDateString("th-TH") : ""}</div>
      </div>
      <div class="mc-progress">
        <div class="progress-track"><div class="progress-fill" style="width:${e.progress || 0}%"></div></div>
        <div class="pct">${e.progress || 0}%</div>
      </div>
      <div class="mc-action" style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn-primary" href="course-player.html?id=${e.courseId}"><i data-lucide="${done && !e.newLessons ? "rotate-ccw" : "play"}" style="width:14px;height:14px"></i>${done ? (e.newLessons ? "เรียนบทใหม่" : "ทบทวนบทเรียน") : ((e.progress || 0) > 0 ? "เรียนต่อ" : "เริ่มเรียน")}</a>
        ${done
          ? (e.certificateUrl
              ? `<button class="btn-secondary" onclick="viewCert('${e.id}')"><i data-lucide="award" style="width:14px;height:14px"></i>ดูเกียรติบัตร</button>`
              : `<button class="btn-secondary" id="claim_${e.id}" onclick="claimCertificate('${e.id}')"><i data-lucide="award" style="width:14px;height:14px"></i>ขอรับเกียรติบัตร</button>`)
          : ""}
      </div>
    </div>`;
  }).join("");
  lucide.createIcons();
  npStagger(listEl, !!animate);
}


// เปิดเกียรติบัตรเป็น popup (มีปุ่มดาวน์โหลด)
function viewCert(enrollId) {
  const e = allEnrollments.find(x => x.id === enrollId);
  if (e && e.certificateUrl) openCertificate(e.certificateUrl, { title: e.courseTitle });
}

// ออกเกียรติบัตรย้อนหลัง/ซ้ำ ผ่าน Cloud Function claimCertificate
function claimCertificate(enrollId) {
  const btn = document.getElementById("claim_" + enrollId);
  if (btn) { btn.disabled = true; btn.textContent = "กำลังออกเกียรติบัตร..."; }
  firebase.app().functions("us-east1").httpsCallable("claimCertificate")({ enrollId })
    .then(res => {
      const e = allEnrollments.find(x => x.id === enrollId);
      if (e) { e.certificateNo = res.data.certificateNo; e.certificateUrl = res.data.certificateUrl; }
      renderList();
      showToast("ออกเกียรติบัตรเรียบร้อย", "success");
      openCertificate(res.data.certificateUrl, { title: e && e.courseTitle });
    })
    .catch(err => {
      console.error(err);
      showToast("ออกเกียรติบัตรไม่สำเร็จ: " + (err.message || err), "error");
      renderList();
    });
}
