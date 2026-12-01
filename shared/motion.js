// =========================================================
// NP-LearnLab — ตัวช่วยอนิเมชัน/การโหลด (โหลดใน <head> ทุกหน้า)
//  1) ตรวจว่าเบราว์เซอร์รองรับ View Transitions ข้ามหน้าหรือไม่ → ใส่ class vt / no-vt ที่ <html>
//  2) เบราว์เซอร์ที่ไม่รองรับ: เฟดเนื้อหาออกก่อนเปลี่ยนหน้า (ดูคู่กับ motion.css)
//  3) npStagger(container) — ให้การ์ดโผล่ไล่ทีละใบ (เล่นครั้งเดียว ไม่เล่นซ้ำเวลาข้อมูลอัปเดตสด)
//  4) npSkeleton.* — สร้างโครงเปล่าระหว่างรอข้อมูล
// =========================================================
(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasVT = "onpagereveal" in window; // เฉพาะเบราว์เซอร์ที่รองรับ cross-document view transitions
  root.classList.add(hasVT ? "vt" : "no-vt");
  window.NP_REDUCED_MOTION = reduce;

  // ── (2) เฟดออกก่อนเปลี่ยนหน้า สำหรับเบราว์เซอร์ที่ไม่มี View Transitions ──
  if (!hasVT && !reduce) {
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      var url;
      try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // ลิงก์ #anchor / หน้าเดิม
      e.preventDefault();
      document.body.classList.add("leaving");
      setTimeout(function () { location.href = a.href; }, 150);
    });
    // กลับมาจาก bfcache (กดย้อนกลับ) แล้วหน้ายังค้างสถานะ leaving
    window.addEventListener("pageshow", function (ev) {
      if (ev.persisted) document.body.classList.remove("leaving");
    });
  }

  // ── (3) การ์ดโผล่ไล่ทีละใบ ──
  window.npStagger = function (container, force) {
    if (!container || reduce) return;
    if (container.__npStaggered && !force) return;
    var kids = container.children;
    if (!kids.length) return;
    for (var i = 0; i < kids.length; i++) kids[i].style.setProperty("--i", Math.min(i, 9));
    container.classList.remove("stagger-in");
    void container.offsetWidth; // รีสตาร์ทอนิเมชัน
    container.classList.add("stagger-in");
    container.__npStaggered = true;
  };

  // ── (4) โครงเปล่าระหว่างโหลด ──
  function repeat(n, html) { var s = ""; for (var i = 0; i < n; i++) s += html; return s; }
  window.npSkeleton = {
    // รายการแบบแถว (การอบรมของฉัน)
    rows: function (n) {
      return repeat(n || 3,
        '<div class="sk-card"><div class="sk sk-ico"></div><div class="sk-body"><div class="sk sk-line" style="width:55%"></div><div class="sk sk-line" style="width:32%"></div></div>' +
        '<div class="sk sk-line" style="width:120px"></div><div class="sk" style="width:104px;height:42px;border-radius:100px"></div></div>');
    },
    // การ์ดตาราง (หลักสูตรทั้งหมด)
    cards: function (n) {
      return repeat(n || 6,
        '<div class="sk-grid-card"><div class="sk sk-cover"></div><div class="sk-body"><div class="sk sk-line" style="width:35%"></div>' +
        '<div class="sk sk-line" style="width:80%;height:16px"></div><div class="sk sk-line" style="width:95%"></div><div class="sk sk-line" style="width:60%"></div></div></div>');
    },
    // หน้าเรียน
    lessons: function (n) {
      return repeat(n || 5,
        '<div style="display:flex;align-items:center;gap:10px;padding:10px"><div class="sk" style="width:26px;height:26px;border-radius:50%"></div>' +
        '<div style="flex:1;display:flex;flex-direction:column;gap:7px"><div class="sk sk-line" style="width:80%"></div><div class="sk sk-line" style="width:40%;height:9px"></div></div></div>');
    },
    content: function () {
      return '<div class="sk sk-line" style="width:22%;height:24px;border-radius:100px;margin-bottom:16px"></div>' +
        '<div class="sk sk-line" style="width:58%;height:26px;margin-bottom:22px"></div>' +
        repeat(5, '<div class="sk sk-line" style="width:100%;margin-bottom:12px"></div>') +
        '<div class="sk sk-line" style="width:70%;margin-bottom:26px"></div>' +
        '<div class="sk" style="height:180px;border-radius:20px"></div>';
    }
  };
})();
