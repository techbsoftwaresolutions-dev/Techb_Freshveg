#!/usr/bin/env node
/**
 * Starts the Android emulator (if one isn't already running) and waits until
 * Android has fully booted. Expo's own launcher gives up after 3 minutes, which
 * a cold boot of a modern system image often exceeds; this waits up to 10.
 *
 * Always a cold boot (about a minute): loading a damaged Quick Boot state once
 * took 9 minutes, and Expo gave up with "It took too long to start".
 *
 * Usage: node scripts/start-emulator.cjs [avdName]
 * Env:   AVD_NAME, EMULATOR_BOOT_TIMEOUT_MIN
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const exe = process.platform === 'win32' ? '.exe' : '';
const adb = path.join(sdk, 'platform-tools', 'adb' + exe);
const emulator = path.join(sdk, 'emulator', 'emulator' + exe);
const cliArgs = process.argv.slice(2);
const avdArg = cliArgs.find((a) => !a.startsWith('--'));
const timeoutMin = Number(process.env.EMULATOR_BOOT_TIMEOUT_MIN) || 10;

for (const bin of [adb, emulator]) {
  if (!fs.existsSync(bin)) {
    console.error(`Not found: ${bin}\nSet ANDROID_HOME to your Android SDK folder.`);
    process.exit(1);
  }
}

// execFile passes args as an array, so SDK paths with spaces are safe.
function run(bin, args, timeout = 15000) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const emulatorSerials = () =>
  run(adb, ['devices'])
    .split(/\r?\n/)
    .map((l) => l.split(/\s+/))
    .filter(([s, state]) => s && s.startsWith('emulator-') && state === 'device')
    .map(([s]) => s);

const PREFERRED = ['Pixel_API_34'];

// "Booted" is not enough: Expo's next steps (adb reverse, a package-manager
// query) time out if the package manager isn't answering yet, so wait for it
// to answer quickly too.
const isBooted = (serial) =>
  run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']) === '1' &&
  run(adb, ['-s', serial, 'shell', 'pm', 'path', 'android'], 8000).startsWith('package:');

// A frozen emulator (common after the PC sleeps) can still be listed as
// "device" while no command ever returns. One that is only booting answers this.
const answers = (serial) => run(adb, ['-s', serial, 'shell', 'echo', 'ok'], 8000) === 'ok';

// Minutes since the emulator was opened (0 if unknown).
const emulatorAgeMin = () => {
  if (process.platform !== 'win32') return 0;
  const cmd =
    "$p = Get-Process qemu-system-x86_64 -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -Last 1; if ($p) { [int]((Get-Date) - $p.StartTime).TotalMinutes }";
  return Number(run('powershell', ['-NoProfile', '-Command', cmd])) || 0;
};

// Expo can't reach Metro on the emulator without this; doing it here means
// Expo's own (short-timeout) attempt is not the only one.
const reversePorts = (serial) => {
  for (const port of [8081, 5055, 3100]) run(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  run(adb, ['start-server'], 30000);

  let serials = emulatorSerials();
  if (serials.some(isBooted)) {
    serials.forEach(reversePorts);
    console.log('✔ Android emulator already running and booted.');
    return;
  }

  // An emulator that is "offline", or listed as "device" but never answers, is
  // hung; Expo would keep failing on it. Close it so a working one can start.
  const listed = run(adb, ['devices'])
    .split(/\r?\n/)
    .filter((l) => /^emulator-\d+\s+(offline|device)/.test(l))
    .map((l) => l.split(/\s+/)[0]);
  if (listed.length && !listed.some(answers)) {
    // One started minutes ago should be up by now, so it is frozen; a new one
    // may just be booting and gets longer.
    const wait = emulatorAgeMin() > 5 ? 30 : 240;
    console.log(`… ${listed.join(', ')} is not answering; checking it for up to ${wait}s before restarting it.`);
    const until = Date.now() + wait * 1000;
    let alive = false;
    while (Date.now() < until && !(alive = listed.some(answers))) await sleep(5000);
    if (!alive) {
      listed.forEach((s) => run(adb, ['-s', s, 'emu', 'kill'], 10000));
      if (process.platform === 'win32') run('taskkill', ['/F', '/IM', 'qemu-system-x86_64.exe'], 15000);
      await sleep(4000);
      console.log('… Closed the hung emulator.');
    }
    serials = emulatorSerials();
  }

  if (serials.length === 0) {
    const avds = run(emulator, ['-list-avds']).split(/\r?\n/).filter(Boolean);
    // Pixel_API_34 first: the Android 37 images (Medium_Phone) hang at boot
    // on this PC, which shows in Expo as "device offline / not authorized".
    const avd = avdArg || process.env.AVD_NAME || PREFERRED.find((n) => avds.includes(n)) || avds[0];
    if (!avd || !avds.includes(avd)) {
      console.error(`AVD "${avd}" not found. Available: ${avds.join(', ') || '(none)'}`);
      process.exit(1);
    }
    console.log(`▶ Starting emulator "${avd}" (cold boot)...`);
    // -no-snapshot: neither load nor save a Quick Boot state.
    // swiftshader: the NVIDIA GPU mode freezes the emulator on this PC, and
    // emulator 37 silently falls back to it for the old "swiftshader_indirect".
    const emuArgs = ['-avd', avd, '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader'];
    const child = spawn(emulator, emuArgs, { detached: true, stdio: 'ignore' });
    child.unref();
  } else {
    console.log('… Emulator is running but still booting.');
  }

  const deadline = Date.now() + timeoutMin * 60 * 1000;
  process.stdout.write('… Waiting for Android to finish booting');
  while (Date.now() < deadline) {
    await sleep(3000);
    serials = emulatorSerials();
    if (serials.some(isBooted)) {
      // Unlock the screen so the app is visible when it opens.
      serials.forEach((s) => run(adb, ['-s', s, 'shell', 'input', 'keyevent', '82']));
      serials.forEach(reversePorts);
      console.log('\n✔ Emulator booted.');
      return;
    }
    process.stdout.write('.');
  }
  console.error(`\n✖ Emulator did not boot within ${timeoutMin} min. Try a cold boot from Android Studio's Device Manager.`);
  process.exit(1);
})();
