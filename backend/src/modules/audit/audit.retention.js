const AuditLog = require("./audit.model");
const Settings = require("../settings/settings.model");
const User = require("../auth/user.model");
const notificationService = require("../notifications/notification.service");

// Monthly audit log clean-up.
//
// Off by default. Once an admin turns it on (say on 15 Oct), the whole log up
// to 15 Nov is deleted on 15 Nov, then up to 15 Dec on 15 Dec, and so on.
// On each of the NOTICE_DAYS before a deletion the admins are told (once a day), so they can download
// it first. A deletion never happens without that notice: if the server was
// off during the notice days, the deletion moves back until they have had it.
// Each deletion leaves one line in the log saying what was removed.

const NOTICE_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;

// Same day next month; 31 Jan → 28/29 Feb, not 3 Mar.
function addMonth(date) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

// The shop's calendar day (IST), e.g. "2027-01-09".
const istDay = (date) => new Date(new Date(date).getTime() + 330 * 60000).toISOString().slice(0, 10);

const noticeFrom = (deleteAt) => new Date(deleteAt.getTime() - NOTICE_DAYS * DAY);

// A plain copy of the settings section, and writing it back.
const read = (settings) => ({ ...(settings.toObject().auditLog || {}) });
function write(settings, a) {
  settings.set("auditLog", a);
  settings.markModified("auditLog");
}

const fmt = (date) =>
  new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** What the admin page and the bell show. */
async function status(now = new Date()) {
  const settings = await Settings.load();
  const a = read(settings);
  const on = Boolean(a.autoDelete && a.nextDeleteAt);
  return {
    autoDelete: Boolean(a.autoDelete),
    noticeDays: NOTICE_DAYS,
    periodStart: on ? a.periodStart : null,
    nextDeleteAt: on ? a.nextDeleteAt : null,
    noticeFrom: on ? noticeFrom(a.nextDeleteAt) : null,
    // Inside the notice days: the page and the bell warn.
    dueSoon: on && now >= noticeFrom(a.nextDeleteAt),
    toDelete: on ? await AuditLog.countDocuments({ createdAt: { $lt: a.nextDeleteAt } }) : 0,
    lastDeletedAt: a.lastDeletedAt || null,
    lastDeletedCount: a.lastDeletedCount || 0,
  };
}

/** Turns monthly deletion on or off. The first deletion is one month from now. */
async function setAutoDelete(on, { req, now = new Date() } = {}) {
  const settings = await Settings.load();
  const a = read(settings);
  const was = Boolean(a.autoDelete);
  if (on && !(was && a.nextDeleteAt)) {
    a.periodStart = now;
    a.nextDeleteAt = addMonth(now);
    a.noticeSentFor = null;
  }
  if (!on) {
    a.periodStart = null;
    a.nextDeleteAt = null;
    a.noticeSentFor = null;
  }
  a.autoDelete = Boolean(on);
  write(settings, a);
  if (req?.user?.id) settings.updatedBy = req.user.id;
  await settings.save();

  if (was !== Boolean(on)) {
    await AuditLog.create({
      actor: req?.user?.id,
      actorName: req?.user?.name || "",
      actorRole: req?.user?.role || "",
      action: "update",
      entity: "Settings",
      entityId: settings._id,
      entityLabel: "audit log",
      changes: { "auditLog.autoDelete": { from: was, to: Boolean(on) } },
      summary: on
        ? `Monthly audit log deletion turned on — first deletion ${fmt(a.nextDeleteAt)}`
        : "Monthly audit log deletion turned off",
      ip: req?.ip || "",
      userAgent: req?.headers?.["user-agent"] || "",
      method: req?.method || "",
      path: req?.originalUrl || "",
    });
  }
  return status(now);
}

async function tellAdmins(deleteAt, from) {
  const admins = await User.find({ role: { $in: ["admin", "super_admin"] }, status: "active" }).select("_id");
  for (const admin of admins) {
    await notificationService.notify(
      admin._id,
      "AUDIT_LOG_DELETE_SOON",
      { date: fmt(deleteAt), from: fmt(from) },
      { audience: "admin" }
    );
  }
  return admins.length;
}

/** The scheduled sweep (jobs/scheduler.js): notice first, then the deletion. */
async function sweep(now = new Date()) {
  const settings = await Settings.load();
  const a = read(settings);
  if (!a.autoDelete || !a.nextDeleteAt) return { skipped: "off" };

  const deleteAt = new Date(a.nextDeleteAt);
  const told = a.noticeSentFor && new Date(a.noticeSentFor).getTime() === deleteAt.getTime();

  // 1. The notice. Missed it (server was off)? Send it now and give the
  //    admins the full notice days before anything is deleted.
  if (!told && now >= noticeFrom(deleteAt)) {
    if (now > noticeFrom(deleteAt).getTime() + DAY) {
      a.nextDeleteAt = new Date(Math.max(deleteAt.getTime(), now.getTime() + NOTICE_DAYS * DAY));
    }
    const notified = await tellAdmins(a.nextDeleteAt, a.periodStart || deleteAt);
    a.noticeSentFor = a.nextDeleteAt;
    a.lastNoticeDay = istDay(now);
    write(settings, a);
    await settings.save();
    return { notified };
  }

  // 1b. A reminder on each of the other notice days (one a day, IST), e.g.
  //     9, 10 and 11 Jan for a deletion on 12 Jan.
  if (told && istDay(now) < istDay(deleteAt) && a.lastNoticeDay !== istDay(now)) {
    const notified = await tellAdmins(deleteAt, a.periodStart || deleteAt);
    a.lastNoticeDay = istDay(now);
    write(settings, a);
    await settings.save();
    return { notified };
  }

  // 2. The deletion.
  if (told && now >= deleteAt) {
    const from = a.periodStart || null;
    const { deletedCount } = await AuditLog.deleteMany({ createdAt: { $lt: deleteAt } });
    await AuditLog.create({
      actorName: "System",
      actorRole: "automatic",
      action: "delete",
      entity: "AuditLog",
      entityLabel: "audit log",
      summary: `Monthly clean-up: deleted ${deletedCount} audit log entries${from ? ` from ${fmt(from)}` : ""} up to ${fmt(deleteAt)}`,
      changes: {},
    });
    a.lastDeletedAt = now;
    a.lastDeletedCount = deletedCount;
    a.periodStart = deleteAt;
    let next = addMonth(deleteAt);
    while (next <= now) next = addMonth(next); // server off for months: next date in the future
    a.nextDeleteAt = next;
    a.noticeSentFor = null;
    write(settings, a);
    await settings.save();
    return { deleted: deletedCount };
  }

  return { waiting: 0 };
}

module.exports = { status, setAutoDelete, sweep, addMonth, NOTICE_DAYS };
