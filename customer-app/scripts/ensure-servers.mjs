// Runs before `npm start` / `npm run start:android` (package.json "pre*").
//
// While developing, the app shows the website running on this computer
// (port 3100), and the website talks to the backend (port 5055). If either is
// not running the app only shows "Can't reach Hosur Basket". So this starts
// whichever is missing, each in its own window (close the window to stop it),
// and waits until the website answers.
import { spawn } from "node:child_process";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const servers = [
  { name: "HB backend", port: 5055, dir: join(repo, "backend") },
  { name: "HB website", port: 3100, dir: join(repo, "website") },
];

const isListening = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.setTimeout(1500);
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("timeout", () => (socket.destroy(), resolve(false)));
    socket.once("error", () => resolve(false));
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function openWindow({ name, dir }) {
  if (process.platform === "win32") {
    // `start` gives it its own console window that stays after this exits.
    spawn("cmd.exe", ["/d", "/c", "start", `"${name}"`, "cmd", "/k", "npm run dev"], {
      cwd: dir,
      detached: true,
      stdio: "ignore",
      windowsVerbatimArguments: true,
    }).unref();
  } else {
    spawn("npm", ["run", "dev"], { cwd: dir, detached: true, stdio: "ignore" }).unref();
  }
}

if (process.env.SKIP_LOCAL_SERVERS === "1") process.exit(0);

for (const server of servers) {
  if (await isListening(server.port)) {
    console.log(`[servers] ${server.name} already running on port ${server.port}.`);
    continue;
  }
  console.log(`[servers] ${server.name} is not running: starting it in a new window…`);
  openWindow(server);
  server.started = true;
}

// Wait for anything just started (the website's first start compiles for a bit).
for (const server of servers.filter((s) => s.started)) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline && !(await isListening(server.port))) await sleep(2000);
  console.log(
    (await isListening(server.port))
      ? `[servers] ${server.name} is up on port ${server.port}.`
      : `[servers] ${server.name} did not start within 2 minutes: look at its window for the error.`
  );
}
