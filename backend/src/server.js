const app = require("./app");
const config = require("./config");
const { connectDb } = require("./config/db");
const scheduler = require("./jobs/scheduler");
const storage = require("./modules/storage/providers");

// True when something (usually another copy of this API, e.g. the
// "HB backend" window or a second terminal) already listens on the port.
function portInUse(port) {
  return new Promise((resolve) => {
    const probe = require("net").createServer();
    probe.once("error", (err) => resolve(err.code === "EADDRINUSE"));
    probe.once("listening", () => probe.close(() => resolve(false)));
    probe.listen(port);
  });
}

async function start() {
  // Checked first: a second copy must not start the scheduler (its jobs would
  // run twice against the same database) before failing on the port.
  if (await portInUse(config.port)) {
    console.log(`\n[api] Port ${config.port} is already in use: the backend is already running (another terminal or the "HB backend" window).`);
    console.log(`[api] Use that one, or close it and type "rs" here to start this one.\n`);
    process.exit(0);
  }

  try {
    await connectDb();
  } catch {
    // connectDb has already explained what went wrong; exiting beats serving
    // an API where every request fails on a database timeout.
    process.exit(1);
  }

  // Scheduled rules (abandoned carts, win-back, stock alerts) run in-process.
  scheduler.start();

  const server = app.listen(config.port, () => {
    console.log(`[api] listening on http://localhost:${config.port}`);
    console.log(`[api] routes mounted at ${config.apiPrefix}`);
    console.log(`[api] health check: http://localhost:${config.port}/api/health`);

    // Image uploads have no fallback, so say so now rather than at the first upload.
    const missing = storage.missingConfig();
    if (missing.length) console.warn(`[api] image uploads disabled — set ${missing.join(", ")}`);
  });

  // Live updates (Socket.io) share the API's port, at /api/socket.io.
  require("./core/realtime").attach(server);

  const shutdown = (signal) => {
    console.log(`\n[api] ${signal} received, shutting down`);
    server.close(() => process.exit(0));
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start();
