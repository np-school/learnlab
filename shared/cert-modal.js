// =========================================================
// NP-LearnLab — popup เกียรติบัตร + ปุ่มดาวน์โหลด (ใช้ร่วมหลายหน้า)
//
//   openCertificate("certificate.html?no=NPL-2569-00001")
//   openCertificate(url, { title: "ชื่อหลักสูตร" })
//
// โหลดเกียรติบัตรจริงจาก certificate.html?popup=1 ใส่ใน iframe (ข้อมูล/QR/ดีไซน์ตรงกับหน้าตรวจสอบทุกอย่าง)
// ปุ่มดาวน์โหลดเรียกฟังก์ชัน downloadCertificate() ในหน้า certificate.html (same-origin)
// =========================================================
(function () {
  let current = null; // { overlay, close }
  const stack = [];   // popup ที่เปิดซ้อนกัน — เฉพาะใบบนสุดที่ตอบสนองปุ่ม Esc/Tab

  function icon(name, size) {
    return '<i data-lucide="' + name + '" style="width:' + (size || 16) + 'px;height:' + (size || 16) + 'px"></i>';
  }
  function esc(t) { return (t || "").toString().replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  // สร้าง popup ทั่วไป (ใช้ซ้ำกับ popup เรียนจบหลักสูตรได้) คืนค่า { overlay, modal, close }
  function createModal(innerHtml, modalClass, label, onClosed) {
    const overlay = document.createElement("div");
    overlay.className = "np-modal-overlay";
    overlay.innerHTML = '<div class="np-modal ' + (modalClass || "") + '" role="dialog" aria-modal="true" aria-label="' + esc(label || "") + '">' + innerHtml + "</div>";
    document.body.appendChild(overlay);

    const prevFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let closed = false;
    const token = {};
    stack.push(token);

    function close() {
      if (closed) return;
      closed = true;
      const si = stack.indexOf(token); if (si > -1) stack.splice(si, 1);
      document.removeEventListener("keydown", onKey, true);
      overlay.classList.remove("show");
      document.body.style.overflow = prevOverflow;
      setTimeout(() => {
        overlay.remove();
        if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) {} }
        if (onClosed) onClosed();
      }, window.NP_REDUCED_MOTION ? 0 : 260);
    }
    function onKey(e) {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === "Escape") { e.stopPropagation(); close(); return; }
      if (e.key === "Tab") { // ให้โฟกัสวนอยู่ใน popup
        const f = overlay.querySelectorAll('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener("keydown", onKey, true);
    overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
    overlay.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));

    if (window.lucide) lucide.createIcons();
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("show")));
    const firstBtn = overlay.querySelector("[data-autofocus]") || overlay.querySelector(".np-modal-close");
    if (firstBtn) setTimeout(() => firstBtn.focus({ preventScroll: true }), 60);
    return { overlay, modal: overlay.firstElementChild, close };
  }
  window.npCreateModal = createModal;
  window.npEscapeHtml = esc;

  function openCertificate(url, opts) {
    opts = opts || {};
    if (current) current.close();

    // รับเฉพาะลิงก์ของเว็บเราเอง (certificate.html?no=...) กัน URL แปลกปลอม
    let u;
    try { u = new URL(url, location.href); } catch (e) { return; }
    if (u.origin !== location.origin || !/certificate\.html$/.test(u.pathname)) { window.open(url, "_blank", "noopener"); return; }
    u.searchParams.set("popup", "1");

    const html =
      '<div class="np-modal-head">' +
        '<div><div class="np-modal-title">เกียรติบัตรของคุณ</div>' +
        '<div class="np-modal-sub" id="certSub">' + (opts.title ? esc(opts.title) : "กำลังโหลดเกียรติบัตร...") + "</div></div>" +
        '<button class="np-modal-close" data-close aria-label="ปิด">' + icon("x", 18) + "</button>" +
      "</div>" +
      '<div class="cert-stage" id="certStage">' +
        '<div class="cert-skel skeleton"><div class="spinner"></div><div>กำลังโหลดเกียรติบัตร...</div></div>' +
        '<div class="cert-err-box" id="certErr">' + icon("alert-triangle", 28) + '<div id="certErrMsg">โหลดเกียรติบัตรไม่สำเร็จ</div></div>' +
        '<iframe id="certFrame" title="เกียรติบัตร" src="' + esc(u.pathname.split("/").pop() + u.search + "&_=" + Date.now()) + '"></iframe>' +
      "</div>" +
      '<div class="np-modal-actions">' +
        '<button class="btn-primary" id="certDlPdf" data-autofocus disabled>' + icon("download", 16) + "<span>ดาวน์โหลด PDF</span></button>" +
        '<button class="btn-secondary" id="certDlPng" disabled>' + icon("image", 16) + "<span>บันทึกเป็นรูปภาพ</span></button>" +
        '<button class="btn-secondary" id="certPrint" disabled>' + icon("printer", 16) + "<span>พิมพ์</span></button>" +
      "</div>";

    const m = createModal(html, "cert-modal", "เกียรติบัตร", () => { window.removeEventListener("message", onMsg); current = null; });
    current = m;

    const $ = id => m.overlay.querySelector("#" + id);
    const stage = $("certStage"), frame = $("certFrame");
    const btns = [$("certDlPdf"), $("certDlPng"), $("certPrint")];

    function onMsg(ev) {
      if (ev.origin !== location.origin || ev.source !== frame.contentWindow || !ev.data) return;
      if (ev.data.type === "cert-ready") {
        stage.classList.add("ready");
        btns.forEach(b => b.disabled = false);
        $("certSub").innerHTML = esc(ev.data.course || opts.title || "") +
          ' <span class="cert-ok">' + icon("badge-check", 14) + "เลขที่ " + esc(ev.data.no || "") + "</span>";
        if (window.lucide) lucide.createIcons();
      } else if (ev.data.type === "cert-error") {
        stage.classList.add("failed");
        $("certErrMsg").textContent = ev.data.message || "โหลดเกียรติบัตรไม่สำเร็จ";
        $("certSub").textContent = "";
      }
    }
    window.addEventListener("message", onMsg);

    // วินิจฉัย: iframe โหลดแล้วแต่ไม่ส่งสัญญาณกลับมา → บอกสาเหตุที่น่าจะเป็นแทนการหมุนค้าง
    function failWith(msg) {
      if (stage.classList.contains("ready") || stage.classList.contains("failed") || current !== m) return;
      $("certErrMsg").textContent = msg; stage.classList.add("failed"); $("certSub").textContent = "";
    }
    frame.addEventListener("load", () => {
      setTimeout(() => {
        if (stage.classList.contains("ready") || stage.classList.contains("failed") || current !== m) return;
        let cw, msg = "";
        try {
          cw = frame.contentWindow;
          const txt = ((cw.document && cw.document.body && cw.document.body.innerText) || "").slice(0, 200);
          if (/404|not found|page not found/i.test(txt) && !cw.document.getElementById("paper")) msg = "ไม่พบไฟล์ certificate.html บนเซิร์ฟเวอร์ (404) — ตรวจว่า deploy hosting แล้ว";
          else if (typeof cw.firebase === "undefined") msg = "โหลด Firebase ไม่ได้ (อาจถูกบล็อก gstatic.com) — ตรวจอินเทอร์เน็ต/เครือข่ายแล้วลองใหม่";
          else if (typeof cw.downloadCertificate !== "function") msg = "หน้าเกียรติบัตรบนเซิร์ฟเวอร์เป็นเวอร์ชันเก่า — deploy hosting ใหม่แล้วกด Ctrl+Shift+R";
        } catch (e) { msg = "เปิดหน้าเกียรติบัตรใน popup ไม่ได้: " + (e && e.message ? e.message : e); }
        if (msg) { console.error("[cert-modal]", msg); failWith(msg); }
      }, 6000);
    });

    // กันกรณี iframe โหลดไม่สำเร็จเงียบ ๆ
    setTimeout(() => {
      if (!stage.classList.contains("ready") && !stage.classList.contains("failed") && current === m) {
        $("certErrMsg").textContent = "ใช้เวลานานกว่าปกติ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";
        stage.classList.add("failed");
      }
    }, 20000);

    function run(btn, kind) {
      const cw = frame.contentWindow;
      if (!cw || typeof cw.downloadCertificate !== "function") { showErr("ยังดาวน์โหลดไม่ได้ กรุณารอให้เกียรติบัตรแสดงก่อน"); return; }
      btn.classList.add("btn-busy");
      btns.forEach(b => { if (b !== btn) b.disabled = true; });
      Promise.resolve(cw.downloadCertificate(kind)).then(r => {
        if (r && r.fallback) showErr("ภาพประกอบบางส่วนไม่อนุญาตให้ดาวน์โหลดตรง ๆ — เปิดหน้าต่างพิมพ์ให้แทน เลือก “บันทึกเป็น PDF” ได้เลย");
        else if (typeof showToast === "function") showToast("ดาวน์โหลดเรียบร้อย", "success");
      }).catch(err => { console.error(err); showErr("ดาวน์โหลดไม่สำเร็จ ลองกด “พิมพ์” แล้วเลือกบันทึกเป็น PDF"); })
        .finally(() => { btn.classList.remove("btn-busy"); btns.forEach(b => b.disabled = false); });
    }
    function showErr(msg) { if (typeof showToast === "function") showToast(msg, "error"); }

    $("certDlPdf").addEventListener("click", () => run($("certDlPdf"), "pdf"));
    $("certDlPng").addEventListener("click", () => run($("certDlPng"), "png"));
    $("certPrint").addEventListener("click", () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { showErr("เปิดหน้าต่างพิมพ์ไม่ได้"); } });
  }

  window.openCertificate = openCertificate;
})();
