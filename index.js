const http = require("http");
http.createServer((q, s) => {
  s.writeHead(200, { "Content-Type": "text/plain" });
  s.end("ok\n");
}).listen(process.env.PORT || 3000, () => console.log("up"));
