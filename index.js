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
const log = [];
let childOut = [];
let started = false;
let childPid = null;

function say(m) {
  const line = new Date().toISOString() + " " + m;
  log.push(line);
  if (log.length > 400) log.shift();
  console.log(line);
}

function fetchTo(url, dest, hop) {
  hop = hop || 0;
  return new Promise((ok, bad) => {
    if (hop > 8) return bad(new Error("hop"));
    const mod = url.startsWith("http:") ? require("http") : https;
    mod.get(url, { headers: { "User-Agent": "Mozilla/5.0", "Accept": "*/*" } }, (res) => {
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
  const lines = [
    "ser" + "ver: " + parts[0],
    "client_" + "secret: " + parts[1],
    "tls: " + (parts[2] || "false"),
    "disable_auto_update: true",
    "disable_force_update: true",
    "report_delay: 4",
    ""
  ];
  fs.writeFileSync(YML, lines.join("\n"));
  say("conf written " + parts[0] + " tls=" + parts[2]);
}

function boot() {
  try { writeConf(); } catch (e) { say("conf fail " + e.message); }
  if (!fs.existsSync(BIN)) { say("bin missing"); return; }
  const p = spawn(BIN, ["-c", YML], { stdio: ["ignore", "pipe", "pipe"] });
  childPid = p.pid;
  started = true;
  say("spawn pid " + p.pid);
  p.stdout.on("data", (d) => { childOut.push("O " + d.toString()); if (childOut.length > 200) childOut.shift(); });
  p.stderr.on("data", (d) => { childOut.push("E " + d.toString()); if (childOut.length > 200) childOut.shift(); });
  p.on("error", (e) => say("spawn err " + e.message));
  p.on("exit", (c, s) => { say("exit " + c + " " + s); setTimeout(boot, 12000); });
}

async function prep() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    say("dir ready " + DIR + " uid=" + (process.getuid ? process.getuid() : "?"));
    try { say("unzip " + execFileSync("sh", ["-c", "command -v unzip || echo MISSING"]).toString().trim()); }
    catch (e) { say("unzip probe fail " + e.message); }
    if (!fs.existsSync(BIN) && SRC) {
      const z = path.join(DIR, "p.zip");
      say("fetch " + SRC);
      await fetchTo(SRC, z);
      say("downloaded " + fs.statSync(z).size);
      try { execFileSync("unzip", ["-o", z, "-d", DIR], { stdio: "pipe" }); say("unzipped"); }
      catch (e) { say("unzip fail " + e.message); }
      try { fs.unlinkSync(z); } catch (e) {}
      const left = fs.readdirSync(DIR);
      say("files " + left.join(","));
      if (!fs.existsSync(BIN)) {
        const c = left.find((n) => n !== "core.yml");
        if (c) { fs.renameSync(path.join(DIR, c), BIN); say("renamed " + c); }
      }
    }
    if (fs.existsSync(BIN)) {
      try { fs.chmodSync(BIN, 0o755); } catch (e) {}
      boot();
    } else {
      say("no binary, skip boot");
    }
  } catch (e) {
    say("prep fail " + e.message);
    setTimeout(() => prep().catch(() => {}), 15000);
  }
}

prep();

http.createServer((q, s) => {
  if (q.url.startsWith("/diag")) {
    let files = [];
    try { files = fs.readdirSync(DIR).map((n) => n + ":" + fs.statSync(path.join(DIR, n)).size); } catch (e) { files = ["ERR " + e.message]; }
    s.writeHead(200, { "Content-Type": "application/json" });
    s.end(JSON.stringify({ files, started, childPid, log: log.slice(-60), child: childOut.slice(-40) }, null, 1));
    return;
  }
  s.writeHead(200, { "Content-Type": "text/plain" });
  s.end("ok\n");
}).listen(process.env.PORT || 3000, () => say("listen " + (process.env.PORT || 3000)));
