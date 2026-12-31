const { getDefaultConfig } = require('expo/metro-config');

// Restarts a frozen Android emulator, so Expo doesn't fail with "device
// offline" / "not authorized". Must never stop Expo itself from starting.
try {
  require('../scripts/emulator-guard.cjs').guardEmulator();
} catch (e) {
  console.warn('[emulator] check skipped:', e.message);
}

module.exports = getDefaultConfig(__dirname);
