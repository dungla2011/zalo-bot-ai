// Bot Zalo cá nhân trả lời khách bằng AI (Gemini), chạy trong Docker.
// - Kiến thức shop: mọi file .txt/.md và .xlsx trong thư mục kien_thuc/ (sửa file là bot dùng ngay, không cần khởi động lại)
// - Bộ nhớ: mỗi khách một thư mục data/khach/<id>/ ; tin gần nhất + bản tóm tắt tin cũ (tổng tối đa 30 KB/khách)
// - Ảnh khách gửi (vd ảnh chuyển khoản): tải về data/khach/<id>/anh/, AI đọc ảnh, ghi kết quả vào bộ nhớ của khách
// - Trang web hộp thư (web.js, http://localhost:3000): xem mọi cuộc chat, chủ tiệm trả lời trực tiếp, bật/tắt AI từng khách
// Bản này lưu bằng FILE cho dễ xem, dễ hiểu; khi nhiều khách có thể chuyển sang database (SQLite, PostgreSQL...).
const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const { Zalo, ThreadType, LoginQRCallbackEventType } = require("zca-js");
const { taoWeb } = require("./web");

const DATA = path.join(__dirname, "data");
const KT = path.join(__dirname, "kien_thuc");
const CRED = path.join(DATA, "cred.json");
const QR = path.join(DATA, "qr.png");
const KEY = process.env.GEMINI_API_KEY || "";
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const SHOP = process.env.SHOP_NAME || "cửa hàng";
const PORT = Number(process.env.WEB_PORT || 3000);

const KB = 1024;
const GIOI_HAN = 30 * KB;   // tổng bộ nhớ một khách (lưu trữ đầy đủ)
const NGUONG = 10 * KB;     // tin gần nhất vượt mức này thì tóm tắt phần cũ
const NUA = NGUONG / 2;     // sau khi tóm tắt: tóm tắt ~1/2, tin gần nhất ~1/2

fs.mkdirSync(path.join(DATA, "khach"), { recursive: true });
const gio = () => new Date().toLocaleString("vi-VN", { hour12: false });
const log = (...a) => console.log(`[${gio()}]`, ...a);

// ---------------- AI (Gemini) ----------------
async function gemini(system, parts) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify({ system_instruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
}

// ---------------- kiến thức của shop ----------------
async function kienThuc() {
  const out = [];
  for (const f of fs.existsSync(KT) ? fs.readdirSync(KT).sort() : []) {
    const p = path.join(KT, f);
    if (/\.(txt|md)$/i.test(f)) {
      out.push(`### ${f}\n${fs.readFileSync(p, "utf8").trim()}`);
    } else if (/\.xlsx$/i.test(f) && !f.startsWith("~$")) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(p);
      wb.eachSheet((ws) => {
        const rows = [];
        ws.eachRow((row) => {
          const v = row.values.slice(1).map((c) => (c && typeof c === "object" ? c.result ?? c.text ?? "" : c ?? ""));
          if (v.some((x) => String(x).trim())) rows.push(v.join(" | "));
        });
        out.push(`### ${f} (trang ${ws.name})\n${rows.join("\n")}`);
      });
    }
  }
  return out.join("\n\n");
}

// ---------------- bộ nhớ từng khách (file) ----------------
function thuMuc(id) {
  const d = path.join(DATA, "khach", id);
  fs.mkdirSync(path.join(d, "anh"), { recursive: true });
  return d;
}
const doc = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "");

function ghiTin(id, ai, noiDung) {
  const d = thuMuc(id);
  const dong = `[${gio()}] ${ai}: ${noiDung.replace(/\s+/g, " ").trim()}\n`;
  fs.appendFileSync(path.join(d, "tin_gan_day.txt"), dong);
  // lưu trữ đầy đủ, chỉ giữ GIOI_HAN byte cuối
  const lt = path.join(d, "luu_tru.txt");
  let s = doc(lt) + dong;
  if (Buffer.byteLength(s) > GIOI_HAN) s = catDau(s, GIOI_HAN);
  fs.writeFileSync(lt, s);
}

// thông tin khách (tên Zalo, AI bật/tắt) và nhật ký chat đầy đủ cho trang web
const fThongTin = (id) => path.join(thuMuc(id), "khach.json");
function thongTin(id) {
  try { return { ten: "", ai: true, ...JSON.parse(doc(fThongTin(id)) || "{}") }; } catch { return { ten: "", ai: true }; }
}
function luuThongTin(id, thayDoi) {
  const t = { ...thongTin(id), ...thayDoi };
  fs.writeFileSync(fThongTin(id), JSON.stringify(t, null, 1));
  web?.phat("khach", { id, ...t });
  return t;
}
// ai: "khach" | "bot" | "chu" (chủ tiệm)
function nhatKy(id, ai, text, anh) {
  const tin = { t: new Date().toISOString(), ai, text, ...(anh ? { anh } : {}) };
  const f = path.join(thuMuc(id), "tin_nhan.jsonl");
  fs.appendFileSync(f, JSON.stringify(tin) + "\n");
  if (fs.statSync(f).size > 2 * GIOI_HAN) fs.writeFileSync(f, catDau(doc(f), GIOI_HAN));
  web?.phat("tin", { id, ...tin });
}

// bỏ phần đầu cho tới khi còn <= n byte, cắt ở đầu dòng
function catDau(s, n) {
  const b = Buffer.from(s);
  let t = b.subarray(b.length - n).toString("utf8");
  const i = t.indexOf("\n");
  return i >= 0 ? t.slice(i + 1) : t;
}

// tin gần nhất quá NGUONG: phần cũ + tóm tắt cũ -> tóm tắt mới (~NUA), giữ NUA byte tin mới nhất
async function gonBoNho(id) {
  const d = thuMuc(id);
  const fTin = path.join(d, "tin_gan_day.txt");
  const tin = doc(fTin);
  if (Buffer.byteLength(tin) <= NGUONG) return;
  const giu = catDau(tin, NUA);
  const cu = tin.slice(0, tin.length - giu.length);
  const fTt = path.join(d, "tom_tat.txt");
  const tt = await gemini(
    `Bạn tóm tắt hội thoại Zalo giữa khách và ${SHOP} để nhân viên nhớ khách. Giữ: tên, số điện thoại, địa chỉ, ` +
      `món đã hỏi/đặt, ngày giờ hẹn, tiền đã chuyển, yêu cầu riêng, việc còn dở. Viết gạch đầu dòng, tối đa ${NUA} ký tự.`,
    [{ text: `TÓM TẮT CŨ:\n${doc(fTt) || "(chưa có)"}\n\nTIN CŨ CẦN GỘP:\n${cu}` }]
  );
  fs.writeFileSync(fTt, catDau(tt, NUA) + "\n");
  fs.writeFileSync(fTin, giu);
  log(`Gọn bộ nhớ khách ${id}: tóm tắt ${Buffer.byteLength(tt)} B, giữ ${Buffer.byteLength(giu)} B tin mới`);
}

// ---------------- ảnh khách gửi ----------------
async function docAnh(id, url) {
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  const ten = `${Date.now()}.jpg`;
  fs.writeFileSync(path.join(thuMuc(id), "anh", ten), buf);
  const mo = await gemini(
    "Bạn đọc ảnh khách gửi cho shop qua Zalo. Nếu là ảnh CHUYỂN KHOẢN/biên lai: ghi ngân hàng, số tiền, thời gian, " +
      "nội dung chuyển khoản, tên người nhận, mã giao dịch. Nếu là ảnh mẫu bánh/sản phẩm: tả ngắn hình dáng, màu, chữ trên đó. " +
      "Ảnh khác: tả ngắn 1-2 câu. Chỉ ghi điều thấy trong ảnh, không đoán.",
    [{ inline_data: { mime_type: r.headers.get("content-type") || "image/jpeg", data: buf.toString("base64") } }]
  );
  fs.appendFileSync(path.join(thuMuc(id), "ghi_nho.txt"), `[${gio()}] Ảnh anh/${ten}: ${mo.replace(/\s+/g, " ")}\n`);
  return { moTa: `[Khách gửi ảnh anh/${ten}] ${mo}`, file: ten };
}

// tên gợi nhớ (alias) chủ shop đặt cho khách trong Zalo: có thì dùng thay tên Zalo của khách (nhớ 5 phút)
const goiNho = { luc: 0, ds: {} };
async function tenGoiNho(api, id) {
  if (Date.now() - goiNho.luc > 5 * 60 * 1000 && api?.getAliasList) {
    goiNho.luc = Date.now();
    try {
      const ds = {};
      for (let trang = 1; trang <= 50; trang++) {
        const items = (await api.getAliasList(100, trang))?.items || [];
        for (const it of items) if (it.alias) ds[String(it.userId)] = it.alias;
        if (items.length < 100) break;
      }
      goiNho.ds = ds;
    } catch (e) { log(`Không lấy được tên gợi nhớ: ${e.message}`); }
  }
  return goiNho.ds[String(id)] || "";
}

// ---------------- trả lời ----------------
async function traLoi(api, msg) {
  const id = msg.threadId;
  const m = msg.data;
  const ten = (await tenGoiNho(api, id)) || m.dName || "khách";
  let noiDung, anh;
  if (typeof m.content === "string") {
    noiDung = m.content;
  } else if (m.msgType === "chat.photo" && m.content?.href) {
    const a = await docAnh(id, m.content.href);
    noiDung = a.moTa;
    anh = a.file;
    if (m.content.title) noiDung += `\nKèm lời: ${m.content.title}`;
  } else {
    noiDung = `[Khách gửi ${m.msgType}, bot chưa đọc được loại này]`;
  }
  log(`Khách ${ten} (${id}): ${noiDung.slice(0, 1000)}`);
  ghiTin(id, `Khách ${ten}`, noiDung);
  if (thongTin(id).ten !== ten) luuThongTin(id, { ten });
  nhatKy(id, "khach", anh ? m.content?.title || "" : noiDung, anh);
  await gonBoNho(id);
  if (!thongTin(id).ai) return log(`AI đang tắt với khách ${ten}, chờ chủ tiệm trả lời`);

  const d = thuMuc(id);
  const system =
    `Bạn là nhân viên trả lời tin nhắn Zalo của ${SHOP}. Xưng "em", gọi khách là "anh/chị", không gọi khách bằng tên Zalo. ` +
    `Trả lời ngắn gọn, thân thiện, tiếng Việt, không dùng markdown. Chỉ dùng thông tin trong KIẾN THỨC CỦA SHOP; ` +
    `điều gì không có thì nói em sẽ hỏi lại chủ tiệm và báo anh/chị sau, không bịa giá hay chính sách. ` +
    `Khách gửi ảnh chuyển khoản thì xác nhận lại số tiền, nội dung đọc được và nói chủ tiệm sẽ kiểm tra tài khoản rồi báo.\n\n` +
    `KIẾN THỨC CỦA SHOP:\n${await kienThuc()}\n\n` +
    `NHỮNG ĐIỀU ĐÃ BIẾT VỀ KHÁCH NÀY (tóm tắt hội thoại cũ):\n${doc(path.join(d, "tom_tat.txt")) || "(khách mới)"}\n\n` +
    `ẢNH KHÁCH ĐÃ GỬI:\n${catDau(doc(path.join(d, "ghi_nho.txt")), 2 * KB) || "(chưa có)"}`;
  const tra = await gemini(system, [{ text: `HỘI THOẠI GẦN NHẤT:\n${doc(path.join(d, "tin_gan_day.txt"))}\n\nViết câu trả lời tiếp theo của shop.` }]);
  if (!tra) return;
  if (!thongTin(id).ai) return;   // chủ tiệm vừa tắt AI trong lúc AI đang nghĩ
  daGui.add(tra);
  await api.sendMessage({ msg: tra }, id, ThreadType.User);
  ghiTin(id, "Shop", tra);
  nhatKy(id, "bot", tra);
  log(`Đã trả lời ${ten}: ${tra.slice(0, 1000)}`);
}

// ---------------- chủ tiệm trả lời (từ trang web hoặc từ app Zalo trên điện thoại) ----------------
const daGui = new Set();   // tin do bot/trang web gửi: Zalo báo lại dạng "tin của mình", không tính là chủ tiệm gõ
function chuTiemNhan(id, text) {
  ghiTin(id, "Shop (chủ tiệm)", text);   // AI đọc được, lần sau trả lời nối tiếp
  nhatKy(id, "chu", text);
  if (thongTin(id).ai) luuThongTin(id, { ai: false });   // người thật đang chat: AI tạm nghỉ với khách này
  log(`Chủ tiệm nhắn ${id}: ${text.slice(0, 1000)} (AI tạm tắt với khách này)`);
}
async function guiTuWeb(api, id, text) {
  daGui.add(text);
  await api.sendMessage({ msg: text }, id, ThreadType.User);
  chuTiemNhan(id, text);
}

// ---------------- trang web ----------------
let web = null;
const TT = { dangNhap: false, coQR: false, shop: SHOP };
function dsKhach() {
  const goc = path.join(DATA, "khach");
  return fs.readdirSync(goc).filter((id) => fs.existsSync(path.join(goc, id, "tin_nhan.jsonl"))).map((id) => {
    const dong = doc(path.join(goc, id, "tin_nhan.jsonl")).trim().split("\n");
    let cuoi = {};
    try { cuoi = JSON.parse(dong[dong.length - 1]); } catch {}
    return { id, ...thongTin(id), cuoi };
  }).sort((a, b) => String(b.cuoi.t || "").localeCompare(String(a.cuoi.t || "")));
}
function tinKhach(id) {
  const f = path.join(DATA, "khach", id, "tin_nhan.jsonl");
  const tin = doc(f).trim().split("\n").filter(Boolean).slice(-300).map((d) => { try { return JSON.parse(d); } catch { return null; } }).filter(Boolean);
  return { id, ...thongTin(id), tin };
}

// ---------------- đăng nhập Zalo ----------------
async function dangNhap() {
  const zalo = new Zalo({ selfListen: true, logging: false });   // nghe cả tin của mình: biết khi chủ tiệm tự trả lời bằng điện thoại
  if (fs.existsSync(CRED)) {
    try {
      const api = await zalo.login(JSON.parse(fs.readFileSync(CRED, "utf8")));
      log("Đăng nhập bằng phiên đã lưu (data/cred.json)");
      return api;
    } catch (e) {
      log("Phiên cũ hết hạn, đăng nhập lại bằng mã QR:", e.message);
    }
  }
  return zalo.loginQR({}, async (ev) => {
    switch (ev.type) {
      case LoginQRCallbackEventType.QRCodeGenerated:
        await ev.actions.saveToFile(QR);
        TT.coQR = true;
        web?.phat("trang-thai", TT);
        log("MỞ FILE data/qr.png VÀ QUÉT BẰNG APP ZALO TRÊN ĐIỆN THOẠI (mã sống khoảng 1 phút)");
        break;
      case LoginQRCallbackEventType.QRCodeExpired:
        log("Mã QR hết hạn, tạo mã mới...");
        ev.actions.retry();
        break;
      case LoginQRCallbackEventType.QRCodeScanned:
        log("Đã quét mã. Bấm Đăng nhập trên điện thoại.");
        break;
      case LoginQRCallbackEventType.QRCodeDeclined:
        log("Bạn đã từ chối đăng nhập trên điện thoại.");
        break;
      case LoginQRCallbackEventType.GotLoginInfo:
        fs.writeFileSync(CRED, JSON.stringify(ev.data));
        fs.rmSync(QR, { force: true });
        TT.coQR = false;
        log("Đã lưu phiên đăng nhập vào data/cred.json (giữ bí mật file này)");
        break;
    }
  });
}

async function main() {
  if (!KEY) throw new Error("Chưa có GEMINI_API_KEY trong file .env");
  let api = null;
  web = taoWeb({
    port: PORT, dataDir: DATA, trangThai: () => TT, dsKhach, tinKhach,
    gui: (id, text) => { if (!api) throw new Error("bot chưa đăng nhập Zalo"); return guiTuWeb(api, id, text); },
    batAI: (id, bat) => { luuThongTin(id, { ai: bat }); log(`AI ${bat ? "BẬT" : "TẮT"} với khách ${id}`); },
  });
  api = await dangNhap();
  TT.dangNhap = true; TT.coQR = false;
  web.phat("trang-thai", TT);
  log(`Bot ${SHOP} đang lắng nghe tin nhắn Zalo...`);
  const hang = new Map();   // mỗi khách một hàng chờ: tin đến dồn dập vẫn trả lời lần lượt
  api.listener.on("message", (msg) => {
    if (msg.type !== ThreadType.User) return;   // bỏ tin nhóm
    if (msg.isSelf) {   // tin của chính tài khoản shop
      const t = typeof msg.data.content === "string" ? msg.data.content : "";
      if (daGui.has(t)) return daGui.delete(t);          // bot/trang web vừa gửi
      if (t) chuTiemNhan(msg.threadId, t);                 // chủ tiệm tự nhắn bằng app Zalo
      return;
    }
    const truoc = hang.get(msg.threadId) || Promise.resolve();
    const sau = truoc.then(() => traLoi(api, msg)).catch((e) => log("LỖI:", e.message));
    hang.set(msg.threadId, sau);
  });
  api.listener.on("closed", (code, reason) => log("Mất kết nối Zalo:", code, reason || ""));
  api.listener.start({ retryOnClose: true });
}

if (require.main === module) {
  main().catch((e) => {
    log("LỖI KHỞI ĐỘNG:", e.message);
    process.exit(1);
  });
}
module.exports = { traLoi, gonBoNho, docAnh, kienThuc, dsKhach, tinKhach };
