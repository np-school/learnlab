// =========================================================
// NP-LearnLab — ลบหลักสูตร (ใช้ร่วมกันหลายหน้า)
//
// ใช้งาน:  openDeleteCourse({ id, title, enrollCount? }, onDone)
//   - แสดงหน้าต่างยืนยัน (ต้องติ๊กรับทราบก่อนจึงกดลบได้)
//   - ตัวลบจริงอยู่ที่ Cloud Function "deleteCourse" (functions/index.js)
//     เพราะต้องลบเนื้อหา (lessons) + การสมัครเรียน (enrollments) ให้ครบ
//     ซึ่งฝั่งเบราว์เซอร์ทำเองไม่ได้ (ผู้สร้างหลักสูตรไม่มีสิทธิ์ลบ enrollments ตาม firestore.rules)
//   - onDone() จะถูกเรียกเมื่อลบสำเร็จ
//
// ต้องโหลด firebase-functions-compat.js ในหน้านั้นด้วย
// =========================================================

let _delCourse = null;
let _delOnDone = null;
let _delBusy = false;

function _buildDeleteModal() {
  if (document.getElementById("deleteCourseModal")) return;

  const wrap = document.createElement("div");
  wrap.className = "modal-overlay";
  wrap.id = "deleteCourseModal";
  wrap.innerHTML = `
    <div class="modal-box">
      <h3>ลบหลักสูตร</h3>
      <p class="del-lead">ต้องการลบหลักสูตร <b id="delCourseName"></b> ใช่หรือไม่?</p>

      <div class="del-box del-remove">
        <div class="del-box-title"><i data-lucide="trash-2" style="width:15px;height:15px"></i>สิ่งที่จะถูกลบถาวร</div>
        <ul>
          <li>เนื้อหา บทเรียน วิดีโอ และแบบทดสอบทั้งหมดของหลักสูตร</li>
          <li id="delEnrollLine">ข้อมูลการสมัครและความคืบหน้าของผู้เรียน</li>
        </ul>
      </div>

      <div class="del-box del-keep">
        <div class="del-box-title"><i data-lucide="shield-check" style="width:15px;height:15px"></i>สิ่งที่ยังอยู่</div>
        <ul>
          <li>เกียรติบัตรที่ออกไปแล้ว ยังตรวจสอบจากเลขที่/QR ได้ตามเดิม</li>
          <li>ไฟล์ที่อัปโหลดไว้บน Google Drive ไม่ถูกลบ</li>
        </ul>
      </div>

      <label class="del-confirm"><input type="checkbox" id="delConfirmChk"><span>ฉันเข้าใจว่าลบแล้วกู้คืนไม่ได้</span></label>

      <div class="modal-actions">
        <button type="button" class="btn-secondary" id="delCancelBtn">ยกเลิก</button>
        <button type="button" class="btn-danger" id="delOkBtn" disabled><i data-lucide="trash-2" style="width:15px;height:15px"></i><span id="delOkLabel">ลบหลักสูตร</span></button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  document.getElementById("delConfirmChk").addEventListener("change", e => {
    if (!_delBusy) document.getElementById("delOkBtn").disabled = !e.target.checked;
  });
  document.getElementById("delCancelBtn").addEventListener("click", () => _closeDeleteModal());
  document.getElementById("delOkBtn").addEventListener("click", _confirmDeleteCourse);
  wrap.addEventListener("click", e => { if (e.target === wrap) _closeDeleteModal(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && wrap.classList.contains("open")) _closeDeleteModal();
  });
}

function openDeleteCourse(course, onDone) {
  if (!course || !course.id) return;
  _buildDeleteModal();
  _delCourse = course;
  _delOnDone = onDone || null;
  _delBusy = false;

  document.getElementById("delCourseName").textContent = "“" + (course.title || "ไม่มีชื่อหลักสูตร") + "”";
  const n = Number(course.enrollCount);
  document.getElementById("delEnrollLine").textContent = n > 0
    ? `ข้อมูลการสมัครและความคืบหน้าของผู้เรียน ${n} คน`
    : "ข้อมูลการสมัครและความคืบหน้าของผู้เรียน (ถ้ามี)";

  const chk = document.getElementById("delConfirmChk");
  chk.checked = false;
  chk.disabled = false;
  document.getElementById("delOkBtn").disabled = true;
  document.getElementById("delCancelBtn").disabled = false;
  document.getElementById("delOkLabel").textContent = "ลบหลักสูตร";

  document.getElementById("deleteCourseModal").classList.add("open");
  if (window.lucide) lucide.createIcons();
}

function _closeDeleteModal(force) {
  if (_delBusy && !force) return; // กำลังลบอยู่ ห้ามปิดกลางคัน
  const m = document.getElementById("deleteCourseModal");
  if (m) m.classList.remove("open");
}

function _confirmDeleteCourse() {
  if (_delBusy || !_delCourse) return;
  if (!(firebase.functions && firebase.app().functions)) {
    showToast("หน้านี้ยังไม่ได้โหลด firebase-functions-compat.js", "error");
    return;
  }

  _delBusy = true;
  document.getElementById("delOkBtn").disabled = true;
  document.getElementById("delConfirmChk").disabled = true;
  document.getElementById("delCancelBtn").disabled = true;
  document.getElementById("delOkLabel").textContent = "กำลังลบ...";

  firebase.app().functions("us-east1")
    .httpsCallable("deleteCourse", { timeout: 120000 })({ courseId: _delCourse.id })
    .then(() => {
      const cb = _delOnDone;
      _delBusy = false;
      _closeDeleteModal(true);
      showToast("ลบหลักสูตรเรียบร้อย", "success");
      if (cb) cb();
    })
    .catch(err => {
      console.error(err);
      _delBusy = false;
      document.getElementById("delConfirmChk").disabled = false;
      document.getElementById("delOkBtn").disabled = !document.getElementById("delConfirmChk").checked;
      document.getElementById("delCancelBtn").disabled = false;
      document.getElementById("delOkLabel").textContent = "ลบหลักสูตร";
      // ฟังก์ชันที่ยังไม่ถูก deploy จะตอบกลับมาว่า NOT FOUND
      const msg = /^not[ _]found$/i.test((err && err.message) || "")
        ? "ยังไม่ได้ deploy ฟังก์ชัน deleteCourse (รัน firebase deploy --only functions)"
        : ((err && err.message) || "ไม่ทราบสาเหตุ");
      showToast("ลบหลักสูตรไม่สำเร็จ: " + msg, "error");
    });
}
