// =========================================================
// NP-LearnLab — Cloud Function: อัปโหลดไฟล์ขึ้น Google Drive (Shared Drive)
// ทำงานฝั่งเซิร์ฟเวอร์ด้วย Service Account แทนการขอ OAuth จากเบราว์เซอร์ครู
// จึงไม่มีปัญหา popup ถูกบล็อก / เปิดใน in-app browser ไม่ได้อีก
//
// ขั้นตอนตั้งค่า (ดูละเอียดใน README เพิ่มเติมด้านล่าง):
// 1. เพิ่มอีเมล Service Account ของโปรเจกต์เป็นสมาชิก Shared Drive
//    (Content manager ขึ้นไป) — อีเมลรูปแบบ
//    <project-id>@appspot.gserviceaccount.com
// 2. ตั้งค่า DRIVE_SHARED_FOLDER_ID ด้านล่างให้ตรงกับของจริง
// 3. firebase deploy --only functions,storage
// =========================================================

const { onObjectFinalized } = require("firebase-functions/v2/storage");
const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { logger } = require("firebase-functions");
const admin = require("firebase-admin");
const { google } = require("googleapis");
const { Readable } = require("stream");

admin.initializeApp();

const DRIVE_SHARED_FOLDER_ID = "0AMfNDNABh-XBUk9PVA"; // แก้เป็นของจริง (เดียวกับที่เคยใช้ในโหมด client-side)
const UPLOAD_PREFIX = "pending-uploads/"; // ต้องตรงกับ path ที่ฝั่งเว็บอัปโหลดเข้ามา

// ทำชื่อให้ปลอดภัยสำหรับใช้เป็นชื่อโฟลเดอร์/ไฟล์บน Drive
// (ตัดอักขระที่มีปัญหา เช่น / ซึ่ง Drive ตีความเป็นตัวคั่นพาธ, จำกัดความยาว)
function sanitizeName(s) {
  return (s || "").toString().replace(/[\/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);
}

// หา/สร้างโฟลเดอร์ของหลักสูตรนี้บน Shared Drive แล้วคืนค่า folderId
// ลำดับการหา: 1) ใช้ driveFolderId ที่แคชไว้ใน courses/{courseId} ถ้ามี
//            2) ค้นหาโฟลเดอร์ชื่อเดียวกันใต้ DRIVE_SHARED_FOLDER_ID (เผื่อเคยสร้างไว้แต่แคชหาย)
//            3) สร้างใหม่ แล้วเขียน driveFolderId กลับไปแคชไว้ที่เอกสารหลักสูตร
async function getOrCreateCourseFolder(drive, courseId, course) {
  if (course.driveFolderId) return course.driveFolderId;

  const folderName = sanitizeName(
    [course.code, course.title, course.ownerName].filter(Boolean).join(" - ")
  ) || `course-${courseId}`;

  const q = [
    `name = '${folderName.replace(/'/g, "\\'")}'`,
    `'${DRIVE_SHARED_FOLDER_ID}' in parents`,
    "mimeType = 'application/vnd.google-apps.folder'",
    "trashed = false"
  ].join(" and ");

  const found = await drive.files.list({
    q,
    fields: "files(id,name)",
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    corpora: "allDrives",
    pageSize: 1
  });

  let folderId;
  if (found.data.files && found.data.files.length) {
    folderId = found.data.files[0].id;
  } else {
    const created = await drive.files.create({
      requestBody: {
        name: folderName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [DRIVE_SHARED_FOLDER_ID]
      },
      fields: "id",
      supportsAllDrives: true
    });
    folderId = created.data.id;
  }

  await admin.firestore().collection("courses").doc(courseId)
    .set({ driveFolderId: folderId }, { merge: true })
    .catch(() => {}); // แคชไม่สำเร็จก็ไม่เป็นไร ครั้งหน้าจะค้นหาซ้ำแทน

  return folderId;
}

exports.uploadToDrive = onObjectFinalized(
  {
    region: "us-east1",
    memory: "512MiB",
    timeoutSeconds: 300
    // ใช้ default compute service account ของโปรเจกต์ (ไม่ต้องขอสิทธิ์ actAs เพิ่ม)
    // ต้องเพิ่มอีเมล 111321772789-compute@developer.gserviceaccount.com
    // เป็นสมาชิก Shared Drive แทน uploadcourse@...
  },
  async (event) => {
    const obj = event.data;
    const filePath = obj.name || "";

    if (!filePath.startsWith(UPLOAD_PREFIX)) return; // ไม่ใช่ path ที่เราสนใจ ข้ามไป

    // รูปแบบ path: pending-uploads/{jobId}/{courseId}/{kind}/{originalFileName}
    // courseId เป็น "_" หมายถึงไม่ผูกกับหลักสูตรใด (อัปขึ้นโฟลเดอร์รากตามเดิม)
    // kind: "lesson" = เอกสารแนบเนื้อหา, "cover" = รูปปกหลักสูตร,
    //       "image" = รูปภาพที่แทรกในเนื้อหาข้อความ, "video" = ไฟล์วิดีโอที่อัปโหลดตรง
    //       (ทั้งหมดไปอยู่โฟลเดอร์ Drive ของหลักสูตรเดียวกัน)
    const parts = filePath.slice(UPLOAD_PREFIX.length).split("/");
    if (parts.length < 4) {
      logger.error("รูปแบบ path ไม่ถูกต้อง:", filePath);
      return;
    }
    const jobId = parts[0];
    const courseId = decodeURIComponent(parts[1]);
    const KNOWN_KINDS = ["cover", "image", "video"];
    const kind = KNOWN_KINDS.includes(parts[2]) ? parts[2] : "lesson";
    const fileName = parts.slice(3).join("/");
    const jobRef = admin.firestore().collection("uploadJobs").doc(jobId);
    const bucket = admin.storage().bucket(obj.bucket);
    const storageFile = bucket.file(filePath);

    try {
      const auth = new google.auth.GoogleAuth({
        scopes: ["https://www.googleapis.com/auth/drive"]
      });
      const drive = google.drive({ version: "v3", auth });

      // หาโฟลเดอร์ปลายทาง: แยกตามหลักสูตรถ้ามี courseId มิฉะนั้นใช้โฟลเดอร์รากตามเดิม
      let parentId = DRIVE_SHARED_FOLDER_ID;
      if (courseId && courseId !== "_") {
        const courseSnap = await admin.firestore().collection("courses").doc(courseId).get();
        if (courseSnap.exists) {
          parentId = await getOrCreateCourseFolder(drive, courseId, courseSnap.data());
        } else {
          logger.error("ไม่พบหลักสูตร courseId=" + courseId + " — อัปขึ้นโฟลเดอร์รากแทน");
        }
      }

      const [buffer] = await storageFile.download();

      const res = await drive.files.create({
        requestBody: { name: fileName, parents: [parentId] },
        media: { mimeType: obj.contentType || "application/octet-stream", body: Readable.from(buffer) },
        fields: "id,name,webViewLink,webContentLink,mimeType,iconLink,thumbnailLink,size",
        supportsAllDrives: true
      });

      const driveFile = res.data;

      // รูปปกหลักสูตร / รูปภาพแทรกในเนื้อหา / วิดีโออัปโหลด / เอกสารแนบ (kind="lesson"):
      // เปิดสิทธิ์ "ดูได้ทุกคนที่มีลิงก์" ทั้งหมด เพื่อให้ฝัง <img src="...">, <iframe src="...">
      // (รวมถึง PDF/เอกสารแนบที่ต้องแสดงตัวอย่างในตัวในหน้าเรียนได้ทันที) โดยผู้เรียนไม่ต้องล็อกอิน
      if (kind === "cover" || kind === "image" || kind === "video" || kind === "lesson") {
        try {
          await drive.permissions.create({
            fileId: driveFile.id,
            requestBody: { role: "reader", type: "anyone" },
            supportsAllDrives: true
          });
        } catch (permErr) {
          logger.error("ตั้งค่าสิทธิ์เปิดสาธารณะไม่สำเร็จ (kind=" + kind + "):", permErr);
        }
        if (kind === "video") {
          // ใช้ Drive preview viewer แบบฝัง iframe ได้ (รองรับ seek/streaming แบบพื้นฐาน)
          driveFile.embedUrl = "https://drive.google.com/file/d/" + driveFile.id + "/preview";
        } else if (kind === "lesson") {
          // เอกสารแนบเนื้อหา — เตรียมลิงก์ preview แบบฝัง iframe ไว้เสมอ (ใช้แสดง PDF แบบอ่านในหน้าได้เลย
          // และยังพอใช้ได้กับไฟล์ Office ทั่วไปที่ Drive แสดงตัวอย่างได้) และถ้าเป็นรูปภาพ เตรียม imageUrl
          // สำหรับฝังเป็น <img> ตรงๆ ด้วย
          driveFile.previewUrl = "https://drive.google.com/file/d/" + driveFile.id + "/preview";
          if ((obj.contentType || "").startsWith("image/")) {
            driveFile.imageUrl = (driveFile.thumbnailLink || "").replace(/=s\d+$/, "=s1600") ||
              ("https://drive.google.com/uc?export=view&id=" + driveFile.id);
          }
        } else {
          driveFile.imageUrl = (driveFile.thumbnailLink || "").replace(/=s\d+$/, "=s1600") ||
            ("https://drive.google.com/uc?export=view&id=" + driveFile.id);
        }
      }

      await jobRef.set({
        status: "done",
        driveFile,
        finishedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (err) {
      logger.error("อัปโหลดขึ้น Drive ไม่สำเร็จ:", err);
      await jobRef.set({
        status: "error",
        error: err.message || String(err),
        finishedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } finally {
      // ลบไฟล์ชั่วคราวใน Storage ทิ้งไม่ว่าจะสำเร็จหรือพลาด
      await storageFile.delete().catch(() => {});
    }
  }
);


// =========================================================
// ออกเกียรติบัตรอัตโนมัติ เมื่อ enrollments/{id}.status เปลี่ยนเป็น 'completed'
// - ทำฝั่งเซิร์ฟเวอร์เท่านั้น ผู้เรียนปลอมเกียรติบัตรเองไม่ได้
// - เลขที่รูปแบบ NPL-{ปี พ.ศ.}-{ลำดับ 5 หลัก} เช่น NPL-2569-00001
// - region ต้องตรงกับที่ตั้งของฐานข้อมูล Firestore (แก้ได้ถ้าไม่ตรง)
// =========================================================
// ออกเกียรติบัตรให้ enrollment ที่เรียนจบแล้ว (ใช้ร่วมกันทั้ง trigger อัตโนมัติ และปุ่ม "ขอรับเกียรติบัตร")
// คืนค่า: certNo ที่ออก/มีอยู่แล้ว หรือ null ถ้าไม่ต้องออก (ยังไม่จบ / ผู้สอนปิดการออกใบ)
async function issueCertificateFor(enrollRef) {
  const db = admin.firestore();
  const snap = await enrollRef.get();
  if (!snap.exists) return null;
  const after = snap.data();
  if (after.status !== "completed") return null;
  if (after.certificateNo) return after.certificateNo;

  const [userSnap, courseSnap] = await Promise.all([
    db.collection("users").doc(after.uid).get(),
    db.collection("courses").doc(after.courseId).get()
  ]);
  const user = userSnap.exists ? userSnap.data() : {};
  const course = courseSnap.exists ? courseSnap.data() : {};
  const design = course.certificate || {};
  if (design.enabled === false) return null; // ผู้สอนปิดการออกเกียรติบัตรของหลักสูตรนี้

  const beYear = new Date().getFullYear() + 543;
  const counterRef = db.collection("counters").doc(`certificates-${beYear}`);

  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(enrollRef);
    if (fresh.data().certificateNo) return fresh.data().certificateNo; // กันรันซ้ำ

    const cSnap = await tx.get(counterRef);
    const next = (cSnap.exists ? cSnap.data().last : 0) + 1;
    const certNo = `NPL-${beYear}-${String(next).padStart(5, "0")}`;

    tx.set(counterRef, { last: next });
    tx.set(db.collection("certificates").doc(certNo), {
      certificateNo: certNo,
      enrollId: enrollRef.id,
      uid: after.uid,
      recipientName: user.name || after.uid,
      courseId: after.courseId,
      courseTitle: after.courseTitle || course.title || "",
      instructorName: course.ownerName || "",
      design, // สำเนาการตั้งค่า ณ วันที่ออก (แก้ภายหลังไม่กระทบใบที่ออกแล้ว)
      completedAt: after.completedAt || admin.firestore.FieldValue.serverTimestamp(),
      issuedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    tx.update(enrollRef, { certificateNo: certNo, certificateUrl: `certificate.html?no=${certNo}` });
    return certNo;
  });
}

exports.issueCertificate = onDocumentUpdated(
  { document: "enrollments/{enrollId}", region: "us-east1" },
  async (event) => {
    const after = event.data.after.data();
    if (!after || after.status !== "completed" || after.certificateNo) return;
    const no = await issueCertificateFor(event.data.after.ref);
    logger.info("issueCertificate", event.params.enrollId, no);
  }
);

// ผู้เรียนกด "ขอรับเกียรติบัตร" — ใช้กับคนที่จบก่อน deploy ระบบนี้ หรือกรณี trigger ตกหล่น
exports.claimCertificate = onCall({ region: "us-east1" }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "กรุณาเข้าสู่ระบบ");
  const enrollId = request.data && request.data.enrollId;
  if (!enrollId || typeof enrollId !== "string") throw new HttpsError("invalid-argument", "ไม่พบรหัสการสมัคร");
  const ref = admin.firestore().collection("enrollments").doc(enrollId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== request.auth.uid) throw new HttpsError("permission-denied", "ไม่มีสิทธิ์");
  if (snap.data().status !== "completed") throw new HttpsError("failed-precondition", "ยังเรียนไม่จบหลักสูตร");
  const certNo = await issueCertificateFor(ref);
  if (!certNo) throw new HttpsError("failed-precondition", "หลักสูตรนี้ปิดการออกเกียรติบัตร");
  return { certificateNo: certNo, certificateUrl: `certificate.html?no=${certNo}` };
});

// =========================================================
// ลบหลักสูตร (เรียกจากหน้าเว็บ) — ทำฝั่งเซิร์ฟเวอร์เพื่อลบข้อมูลที่เกี่ยวข้องให้ครบ
// สิทธิ์: เจ้าหน้าที่ (staff / super admin) หรือผู้สร้างหลักสูตรนั้นเอง
// ลบ:    การสมัครเรียน (enrollments) + เนื้อหา (lessons) + ตัวหลักสูตร
// ไม่ลบ: เกียรติบัตรที่ออกแล้ว (ยังตรวจสอบเลขที่/QR ได้) และไฟล์บน Google Drive
// =========================================================
const SUPER_ADMIN_EMAIL = "nattapol@nongki.ac.th"; // ต้องตรงกับใน firestore.rules / firebase-init.js

exports.deleteCourse = onCall({ region: "us-east1", timeoutSeconds: 120 }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "กรุณาเข้าสู่ระบบ");
  const courseId = request.data && request.data.courseId;
  if (!courseId || typeof courseId !== "string" || courseId.includes("/")) {
    throw new HttpsError("invalid-argument", "ไม่พบรหัสหลักสูตร");
  }

  const db = admin.firestore();
  const courseRef = db.collection("courses").doc(courseId);
  const [courseSnap, userSnap] = await Promise.all([
    courseRef.get(),
    db.collection("users").doc(request.auth.uid).get()
  ]);
  if (!courseSnap.exists) throw new HttpsError("not-found", "ไม่พบหลักสูตรนี้ (อาจถูกลบไปแล้ว)");

  const roles = (userSnap.exists && userSnap.data().roles) || [];
  const isStaff = roles.includes("staff") || request.auth.token.email === SUPER_ADMIN_EMAIL;
  const isOwner = roles.includes("instructor") && courseSnap.data().ownerUid === request.auth.uid;
  if (!isStaff && !isOwner) throw new HttpsError("permission-denied", "ไม่มีสิทธิ์ลบหลักสูตรนี้");

  // 1) ลบการสมัครเรียนของหลักสูตรนี้ ทีละชุด
  let enrollDeleted = 0;
  for (;;) {
    const snap = await db.collection("enrollments").where("courseId", "==", courseId).limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    enrollDeleted += snap.size;
  }

  // 2) ลบตัวหลักสูตรพร้อม subcollection (lessons)
  await db.recursiveDelete(courseRef);

  logger.info("deleteCourse", { courseId, by: request.auth.uid, enrollDeleted });
  return { ok: true, enrollDeleted };
});
