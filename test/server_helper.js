// Starts the real server on a free port with its own settings file and vault.
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("path");

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// `nodeArgs` can preload a stub ("-r", file), e.g. to answer Wikipedia requests.
async function startServer(env, nodeArgs = []) {
  const port = await freePort();
  const child = spawn(process.execPath, [...nodeArgs, path.join(__dirname, "..", "server.js")], {
    env: { PATH: process.env.PATH, ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  await new Promise((resolve, reject) => {
    const onData = (chunk) => {
      output += chunk;
      if (output.includes("server running")) resolve();
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("exit", () => reject(new Error(`server exited: ${output}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, url, body) => {
    const resp = await fetch(base + url, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
    });
    const text = await resp.text();
    if (!resp.ok) throw new Error(`${resp.status} ${text}`);
    return JSON.parse(text);
  };
  return {
    base,
    get: (url) => call("GET", url),
    post: (url, body) => call("POST", url, body),
    stop: () => new Promise((resolve) => { child.once("exit", resolve); child.kill(); })
  };
}

module.exports = { startServer };
