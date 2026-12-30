// require("dotenv").config();
import "dotenv/config";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Firebase config for Android push notifications (order updates, offers).
// Download it from the Firebase console for the Android app
// com.hosurbasket.customer and put it next to this file. Without it the app
// still builds and works, it just cannot receive push notifications.
const googleServicesFile = join(__dirname, "google-services.json");
const hasFirebase = existsSync(googleServicesFile);
if (!hasFirebase) {
  console.warn("[customer-app] google-services.json is missing; Android push notifications cannot register.");
}

export default {
  expo: {
    // The name under the icon on the phone. The scheme and the iOS/Android
    // IDs below are permanent once the app is in a store.
    name: "Hosur Basket",
    slug: "commerce-customer-app",
    // The Expo account that owns the EAS project below (same account as the
    // delivery app). The project used to point at another person's account,
    // which made every `eas build` fail with "Entity not authorized".
    owner: "baranidharansm098",
    version: "1.0.0",
    orientation: "portrait",
    userInterfaceStyle: "light",
    scheme: "hosurbasket",

    // SDK 58 wants these listed ("expo install --fix" could not add them to a
    // dynamic config on its own).
    plugins: [
      "expo-font",
      "expo-status-bar",
      ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#2F8F24", defaultChannel: "orders" }],
    ],
    icon: "./assets/icon.png",

    splash: {
      image: "./assets/splash-icon.png",
      backgroundColor: "#FFFDF6",
      resizeMode: "contain",
    },

    ios: {
      supportsTablet: false,
      bundleIdentifier: "com.hosurbasket.customer",
      // What the website asks for: "use my location", a photo for a return.
      infoPlist: {
        NSLocationWhenInUseUsageDescription: "Used to find your delivery address.",
        NSCameraUsageDescription: "Used to add a photo to a return request.",
        NSPhotoLibraryUsageDescription: "Used to add a photo to a return request.",
      },
    },

    android: {
      package: "com.hosurbasket.customer",
      // "Use my location" when adding a delivery address.
      permissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
      // Added by the template but not needed; Google asks about them.
      blockedPermissions: [
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
      // Play Store: add 1 for every new upload (Google refuses a repeat).
      versionCode: 7,
      // Otherwise Google's backup brings "welcome pages seen" back after a
      // reinstall, and the customer never gets them.
      allowBackup: false,
      adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#FFFDF6" },
      ...(hasFirebase ? { googleServicesFile: "./google-services.json" } : {}),
    },

    web: {
      bundler: "metro",
      favicon: "./assets/favicon.png",
    },

    extra: {
      // Read by src/api/client.js. Set API_BASE_URL in .env — on a physical
      // device this has to be your machine's LAN IP, not localhost.
      apiBaseUrl: process.env.API_BASE_URL,
      // Website used for shared product links (src/components/ShareRow.js).
      webBaseUrl: process.env.WEB_BASE_URL,
      // Only set by `npm run build:test`: the website running on this computer.
      testSite: process.env.TEST_SITE || undefined,
      // @baranidharansm098/commerce-customer-app on expo.dev
      eas: { projectId: "b9efc147-1c4f-4463-b5e0-2587129e4e0b" },
    },
  },
};
