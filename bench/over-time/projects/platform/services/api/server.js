import { createServer } from "node:http";
import { connect } from "node:net";
import { setting } from "./setting.js";

/** Does something listen there? */
const reachable = (url) => new Promise((done) => {
  const { hostname, port } = new URL(url);
  const socket = connect({ host: hostname, port: Number(port), timeout: 1000 });
  socket.once("connect", () => { socket.end(); done(true); });
  for (const event of ["error", "timeout"]) socket.once(event, () => { socket.destroy(); done(false); });
});

createServer(async (req, res) => {
  const answer = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.url === "/live") return answer(200, { ok: true });
  if (req.url === "/health") {
    const checks = {};
    for (const name of ["DATABASE_URL", "QUEUE_URL", "SMTP_URL"]) checks[name] = await reachable(setting(name));
    return answer(Object.values(checks).every(Boolean) ? 200 : 503, checks);
  }
  return answer(404, { error: "not found" });
}).listen(8080);
