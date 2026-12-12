#!/usr/bin/env node
/**
 * Starts the Android emulator (if one isn't already running) and waits until
 * Android has fully booted. Expo's own launcher gives up after 3 minutes, which
 * a cold boot of a modern system image often exceeds; this waits up to 10.
 *
 * Usage: node scripts/start-emulator.cjs [avdName] [--cold]
 *        --cold  ignore the saved Quick Boot state (use if the emulator freezes)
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
const cold = cliArgs.includes('--cold');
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

const isBooted = (serial) => run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']) === '1';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  run(adb, ['start-server'], 30000);

  let serials = emulatorSerials();
  if (serials.some(isBooted)) {
    console.log('✔ Android emulator already running and booted.');
    return;
  }

  if (serials.length === 0) {
    const avds = run(emulator, ['-list-avds']).split(/\r?\n/).filter(Boolean);
    const avd = avdArg || process.env.AVD_NAME || avds[0];
    if (!avd || !avds.includes(avd)) {
      console.error(`AVD "${avd}" not found. Available: ${avds.join(', ') || '(none)'}`);
      process.exit(1);
    }
    console.log(`▶ Starting emulator "${avd}" (${cold ? 'cold boot' : 'Quick Boot'})...`);
    const emuArgs = ['-avd', avd, '-no-boot-anim'];
    if (cold) emuArgs.push('-no-snapshot-load');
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
      console.log('\n✔ Emulator booted.');
      return;
    }
    process.stdout.write('.');
  }
  console.error(`\n✖ Emulator did not boot within ${timeoutMin} min. Try a cold boot from Android Studio's Device Manager.`);
  process.exit(1);
})();
