/**
 * Keeps a frozen Android emulator from breaking `expo start`.
 *
 * After the PC sleeps the emulator can freeze. Expo then fails with "device
 * offline", "not authorized", "Couldn't reverse port 8081" or "package query".
 * Each app's metro.config.js calls guardEmulator(), so this also works for a
 * plain `npx expo start`:
 *   - before Expo is ready: a frozen emulator is closed and started again;
 *   - while Expo runs: it is checked every 30s and restarted if it freezes.
 * It does nothing when no emulator is open, for real phones, or in app builds.
 * Turn it off with EMULATOR_GUARD=0.
 */
const { execFile, spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const adb = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const starter = path.join(__dirname, 'start-emulator.cjs');

const run = (args) =>
  new Promise((resolve) => {
    execFile(adb, args, { timeout: 8000, windowsHide: true }, (err, out) => resolve(err ? '' : String(out).trim()));
  });

// True only when an emulator is open and none of them answers.
async function isStuck() {
  const serials = (await run(['devices']))
    .split(/\r?\n/)
    .filter((l) => /^emulator-\d+\s+(offline|device|unauthorized)/.test(l))
    .map((l) => l.split(/\s+/)[0]);
  if (!serials.length) return false;
  const replies = await Promise.all(serials.map((s) => run(['-s', s, 'shell', 'echo', 'ok'])));
  return !replies.includes('ok');
}

const restart = () => spawnSync(process.execPath, [starter, '--cold'], { stdio: ['ignore', 'inherit', 'inherit'] });

async function watch() {
  process.on('disconnect', () => process.exit(0)); // Expo was closed
  let misses = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, 30000));
    misses = (await isStuck()) ? misses + 1 : 0;
    if (misses >= 2) {
      console.log('\n[emulator] The emulator froze. Restarting it; press "a" again once it has booted.');
      restart();
      misses = 0;
    }
  }
}

function guardEmulator() {
  if (process.env.EMULATOR_GUARD === '0' || global.__emulatorGuard) return;
  if (!process.argv.includes('start') || !fs.existsSync(adb)) return;
  global.__emulatorGuard = true;
  spawnSync(process.execPath, [__filename, '--check'], { stdio: ['ignore', 'inherit', 'inherit'] });
  const child = spawn(process.execPath, [__filename, '--watch'], {
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    windowsHide: true,
  });
  child.on('error', () => {});
  child.unref();
  child.channel?.unref();
}

module.exports = { guardEmulator };

if (require.main === module) {
  if (process.argv.includes('--watch')) watch();
  else isStuck().then((stuck) => stuck && restart());
}
