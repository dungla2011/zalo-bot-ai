// Trang web hộp thư: xem mọi cuộc chat, chủ tiệm trả lời trực tiếp, bật/tắt AI từng khách.
// Chạy chung tiến trình với bot (Zalo chỉ cho MỘT chương trình lắng nghe tin mỗi tài khoản).
// Không cần thư viện ngoài: dùng http có sẵn của Node; tin mới đẩy về trình duyệt bằng Server-Sent Events.
const http = require("http");
const fs = require("fs");
const path = require("path");

function taoWeb({ port, dataDir, trangThai, dsKhach, tinKhach, gui, batAI }) {
  const ketNoi = new Set();   // các trình duyệt đang mở trang

  function phat(loai, duLieu) {
    const s = `event: ${loai}\ndata: ${JSON.stringify(duLieu)}\n\n`;
    for (const res of ketNoi) res.write(s);
  }

  const json = (res, code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(obj));
  };
  const docBody = (req) =>
    new Promise((ok) => {
      let s = "";
      req.on("data", (c) => (s += c));
      req.on("end", () => {
        try { ok(JSON.parse(s || "{}")); } catch { ok({}); }
      });
    });
  const hopLe = (id) => /^[0-9A-Za-z_-]{1,40}$/.test(id);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    try {
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(fs.readFileSync(path.join(__dirname, "web", "index.html")));
      }
      if (req.method === "GET" && url.pathname === "/qr.png") {
        const f = path.join(dataDir, "qr.png");
        if (!fs.existsSync(f)) return json(res, 404, { loi: "không có mã QR" });
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
        return res.end(fs.readFileSync(f));
      }
      if (req.method === "GET" && url.pathname === "/api/trang-thai") return json(res, 200, trangThai());
      if (req.method === "GET" && url.pathname === "/api/su-kien") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        res.write(": ok\n\n");
        ketNoi.add(res);
        req.on("close", () => ketNoi.delete(res));
        return;
      }
      if (p[0] === "api" && p[1] === "khach") {
        if (req.method === "GET" && p.length === 2) return json(res, 200, dsKhach());
        const id = p[2];
        if (!hopLe(id)) return json(res, 400, { loi: "mã khách sai" });
        if (req.method === "GET" && p.length === 3) return json(res, 200, tinKhach(id));
        if (req.method === "POST" && p[3] === "gui") {
          const { text } = await docBody(req);
          if (!text || !String(text).trim()) return json(res, 400, { loi: "chưa có nội dung" });
          await gui(id, String(text).trim());
          return json(res, 200, { ok: true });
        }
        if (req.method === "POST" && p[3] === "ai") {
          const { bat } = await docBody(req);
          batAI(id, !!bat);
          return json(res, 200, { ok: true });
        }
      }
      if (req.method === "GET" && p[0] === "anh" && p.length === 3 && hopLe(p[1]) && /^[0-9]+\.jpg$/.test(p[2])) {
        const f = path.join(dataDir, "khach", p[1], "anh", p[2]);
        if (fs.existsSync(f)) {
          res.writeHead(200, { "Content-Type": "image/jpeg" });
          return res.end(fs.readFileSync(f));
        }
      }
      json(res, 404, { loi: "không có" });
    } catch (e) {
      json(res, 500, { loi: e.message });
    }
  });
  setInterval(() => phat("ping", {}), 25000).unref();   // giữ kết nối SSE
  server.listen(port, () => console.log(`Trang hộp thư: http://localhost:${port}`));
  return { phat };
}

module.exports = { taoWeb };
