const rules = require("./rules");

// A small in-process scheduler.
//
// Deliberately not a cron library and not a queue: this runs one store's
// housekeeping, and an interval timer with an overlap guard is the honest
// amount of machinery for that. When the business outgrows one API process,
// these same functions move behind BullMQ without changing.

const JOBS = [
  // UPI QR payments (checkout "Scan QR" and the rider's QR): confirm paid
  // orders even when nobody is watching the QR screen any more.
  // Online orders left unpaid for an hour are cancelled (stock goes back).
  { name: "unpaidOrders", everyMinutes: 10, run: () => require("../modules/payments/payment.service").expireUnpaidOrders() },
  { name: "qrPayments", everyMinutes: 1, run: () => require("../modules/payments/payment.service").sweepOpenQrPayments() },
  // Orders taken after the cut-off: an hour before the morning run the
  // customer is reminded ("arriving by 7:00 am") and the owner gets the list.
  { name: "morningDeliveryReminders", everyMinutes: 5, run: () => require("../modules/orders/order.service").morningReminders() },
  { name: "abandonedCarts", everyMinutes: 15, run: rules.abandonedCarts },
  { name: "wishlistWatches", everyMinutes: 60, run: rules.wishlistWatches },
  // "Notify me" on out-of-stock items: tell customers once it is back.
  { name: "stockAlerts", everyMinutes: 10, run: () => require("../modules/stockAlerts/stockAlert.service").sweep() },
  { name: "lowStockAlerts", everyMinutes: 12 * 60, run: rules.lowStockAlerts },
  { name: "winBack", everyMinutes: 24 * 60, run: rules.winBack },
  { name: "expireCarts", everyMinutes: 24 * 60, run: rules.expireCarts },
  { name: "expireLoyalty", everyMinutes: 24 * 60, run: rules.expireLoyalty },
  { name: "purgeNotifications", everyMinutes: 60, run: rules.purgeNotifications },
  // Monthly audit log deletion, when an admin has turned it on: notice 3 days
  // before, then the deletion (modules/audit/audit.retention.js).
  { name: "auditLogRetention", everyMinutes: 60, run: () => require("../modules/audit/audit.retention").sweep() },
];

const STAGGER_MS = 47 * 1000;
const STARTUP_PURGE_MS = 2 * 60 * 1000;

const timers = []; // intervals and the timeouts that start them; stop() clears both
const running = new Set();
const lastRun = new Map();

async function runJob(job) {
  // A slow sweep must not stack on itself — skip rather than queue.
  if (running.has(job.name)) return null;
  running.add(job.name);

  const startedAt = Date.now();
  try {
    const result = await job.run();
    lastRun.set(job.name, { at: new Date(), ms: Date.now() - startedAt, result });
    if (result && !result.skipped) {
      const summary = Object.entries(result)
        .filter(([, value]) => typeof value === "number" && value > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join(" ");
      if (summary) console.log(`[jobs] ${job.name}: ${summary}`);
    }
    return result;
  } catch (err) {
    lastRun.set(job.name, { at: new Date(), ms: Date.now() - startedAt, error: err.message });
    console.warn(`[jobs] ${job.name} failed:`, err.message);
    return null;
  } finally {
    running.delete(job.name);
  }
}

function start() {
  if (process.env.DISABLE_JOBS === "true") {
    console.log("[jobs] disabled by DISABLE_JOBS");
    return;
  }

  JOBS.forEach((job, index) => {
    const interval = job.everyMinutes * 60 * 1000;
    // Each job gets its own offset (~47 s apart), so sweeps whose intervals
    // line up (10, 15 and 60 min all meet on the hour) never hit the database
    // at the same moment as each other — or as a burst of shoppers.
    const offset = (index + 1) * STAGGER_MS;
    const delay = setTimeout(() => {
      const timer = setInterval(() => runJob(job), interval);
      // Do not hold the process open for a timer — a shutdown should not wait
      // twelve hours for the next low-stock sweep.
      timer.unref?.();
      timers.push(timer);
    }, offset);
    delay.unref?.();
    timers.push(delay);
  });

  // Clear what has already expired soon, not an hour from now — but not in the
  // same moment as the request that just woke the process up.
  const purge = setTimeout(() => trigger("purgeNotifications").catch(() => {}), STARTUP_PURGE_MS);
  purge.unref?.();
  timers.push(purge);

  // New orders nobody has opened yet are pushed again every half minute.
  require("../modules/orders/orderAlerts").startRepeating();

  console.log(`[jobs] ${JOBS.length} scheduled rules running`);
}

function stop() {
  for (const timer of timers) {
    clearTimeout(timer);
    clearInterval(timer);
  }
  timers.length = 0;
  require("../modules/orders/orderAlerts").stopRepeating();
}

/** Runs one job immediately — used by the admin's "run now" button and tests. */
async function trigger(name) {
  const job = JOBS.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown job: ${name}`);
  return runJob(job);
}

const status = () =>
  JOBS.map((job) => ({
    name: job.name,
    everyMinutes: job.everyMinutes,
    running: running.has(job.name),
    last: lastRun.get(job.name) || null,
  }));

module.exports = { start, stop, trigger, status, JOBS };
