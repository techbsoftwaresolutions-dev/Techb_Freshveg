import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import WebShell from "./src/web/WebShell";

// The customer app is the Hosur Basket website, full screen, so it always has
// the same pages, design and features as the website: publish the website and
// the app is updated too.
export default function App() {
  return (
    <SafeAreaProvider>
      <WebShell />
    </SafeAreaProvider>
  );
}
