import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Image, Keyboard, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { SITE, isElsewhere, isOurs } from "./config";
import { BACK, START, WATCH, checkKeyboard, openPath, pushToken } from "./bridge";
import { getPushToken, onNotificationTap } from "./push";
import { siteFixes } from "./siteFixes";
import Intro, { useIntro } from "../intro/Intro";

const VERSION = Constants.expoConfig?.version || "1.0.0";
const GREEN = "#0f4a23"; // the website's own top-bar colour

// Opens a phone number, UPI app, WhatsApp, map… outside the app.
// Chrome-style "intent://" links (some UPI buttons) are turned into plain ones.
function openOutside(url) {
  let target = url;
  let fallback = "";
  if (/^intent:/i.test(url)) {
    const [link, extras = ""] = url.split("#Intent;");
    const scheme = extras.match(/(?:^|;)scheme=([^;]+)/)?.[1];
    fallback = decodeURIComponent(extras.match(/S\.browser_fallback_url=([^;]+)/)?.[1] || "");
    if (!scheme) target = fallback;
    else target = link.replace(/^intent:/i, `${scheme}:`);
  }
  if (!target) return;
  Linking.openURL(target).catch(() => {
    if (/^https:\/\//.test(fallback)) Linking.openURL(fallback).catch(() => {});
  });
}

export default function WebShell() {
  const insets = useSafeAreaInsets();
  const [intro, introDone] = useIntro(); // three pages, first open only
  const web = useRef(null);
  const [loaded, setLoaded] = useState(false); // first page is on screen
  const [failed, setFailed] = useState(false); // no internet / site down
  const [key, setKey] = useState(0); // a new web view after a crash
  const [start, setStart] = useState(SITE);
  const loadedRef = useRef(false);
  const failedRef = useRef(false);

  const setReady = (on) => {
    loadedRef.current = on;
    setLoaded(on);
  };
  const setError = (on) => {
    failedRef.current = on;
    setFailed(on);
  };

  const restart = useCallback(() => {
    setError(false);
    setReady(false);
    setKey((n) => n + 1);
  }, []);

  // ---- phone's Back button
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!loadedRef.current || failedRef.current || !web.current) return false; // leaves the app
      web.current.injectJavaScript(BACK);
      return true;
    });
    return () => sub.remove();
  }, []);

  // ---- keyboard
  // Newer phones' web view makes room for the keyboard by itself; older ones
  // let it cover the page. So the page is asked what it can see, and space is
  // added only when the keyboard is covering it (never both: that left a gap).
  const [space, setSpace] = useState(0);
  const keyboard = useRef(0); // its height, 0 when closed
  const fullHeight = useRef(0); // the web view's height without the keyboard
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    let timer;
    const shown = Keyboard.addListener("keyboardDidShow", (e) => {
      keyboard.current = e.endCoordinates.height;
      clearTimeout(timer);
      timer = setTimeout(() => web.current?.injectJavaScript(checkKeyboard(fullHeight.current)), 300);
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      clearTimeout(timer);
      keyboard.current = 0;
      setSpace(0);
    });
    return () => {
      clearTimeout(timer);
      shown.remove();
      hidden.remove();
    };
  }, []);

  // ---- tapped notification → its order
  useEffect(
    () =>
      onNotificationTap((path) => {
        if (loadedRef.current) web.current?.injectJavaScript(openPath(path));
        else setStart(`${SITE}${path}`);
      }),
    []
  );

  const onMessage = async ({ nativeEvent }) => {
    let msg;
    try {
      msg = JSON.parse(nativeEvent.data);
    } catch {
      return;
    }
    if (msg?.type === "keyboard") {
      // Bank pages need this too.
      if (msg.covered && keyboard.current) setSpace(keyboard.current);
      return;
    }
    // Only our own pages may do the rest, not a bank's payment page.
    if (!isOurs(nativeEvent.url)) return;
    if (msg.type === "exit") BackHandler.exitApp();
    if (msg.type === "broken") setError(true); // see WATCH in bridge.js
    if (msg.type === "online" && failedRef.current) restart();
    if (msg.type === "share") {
      const message = [msg.text, msg.url && !String(msg.text).includes(msg.url) ? msg.url : ""].filter(Boolean).join("\n");
      Share.share({ title: msg.title, message: message || msg.title }).catch(() => {});
    }
    // Sent by the website once someone is signed in (components/AppBridge.jsx).
    if (msg.type === "signed-in") {
      const token = await getPushToken();
      if (token) web.current?.injectJavaScript(pushToken(token, Platform.OS));
    }
  };

  // Our pages and payment / bank pages stay here; everything else opens outside.
  const allow = ({ url, isTopFrame }) => {
    if (/^(about|data|blob):/i.test(url)) return true;
    if (!/^https?:/i.test(url)) {
      if (!/^(javascript|file|content):/i.test(url)) openOutside(url);
      return false;
    }
    if (isTopFrame !== false && isElsewhere(url)) {
      openOutside(url);
      return false;
    }
    return true;
  };

  // target="_blank" / window.open
  const onOpenWindow = ({ nativeEvent: { targetUrl } }) => {
    if (!targetUrl || /^(about|javascript|file|content):/i.test(targetUrl)) return;
    if (isOurs(targetUrl)) web.current?.injectJavaScript(openPath(targetUrl));
    else openOutside(targetUrl);
  };

  return (
    <View style={styles.fill}>
      <StatusBar style={intro ? "dark" : "light"} />
      <View style={[styles.fill, { paddingTop: insets.top }]} importantForAccessibility={intro ? "no-hide-descendants" : "auto"}>
        <View style={[styles.page, { paddingBottom: insets.bottom + space }]}>
          <WebView
            key={key}
            ref={web}
            source={{ uri: start }}
            style={styles.page}
            // The website reads this to hide "Install the app" and similar, and
            // shows the version (app.config.js) under Profile → Delete account.
            applicationNameForUserAgent={`HosurBasketApp/${VERSION}`}
            originWhitelist={["*"]}
            injectedJavaScriptBeforeContentLoaded={START + WATCH + siteFixes(VERSION)}
            onMessage={onMessage}
            onLayout={({ nativeEvent }) => {
              if (!keyboard.current) fullHeight.current = nativeEvent.layout.height;
            }}
            onShouldStartLoadWithRequest={allow}
            onOpenWindow={onOpenWindow}
            onLoadEnd={() => !failedRef.current && setReady(true)}
            onError={() => setError(true)}
            onHttpError={({ nativeEvent }) => {
              if (!loadedRef.current && nativeEvent.statusCode >= 500) setError(true);
            }}
            onRenderProcessGone={restart}
            onContentProcessDidTerminate={restart}
            domStorageEnabled
            geolocationEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsBackForwardNavigationGestures
            setBuiltInZoomControls={false}
            textZoom={100}
            overScrollMode="never"
            webviewDebuggingEnabled={__DEV__}
          />

          {!loaded && !failed ? (
            <View style={[StyleSheet.absoluteFill, styles.center]}>
              <Image source={require("../../assets/logo-mark.png")} style={styles.logo} resizeMode="contain" />
              <ActivityIndicator color="#1b7a3a" style={styles.gap} />
            </View>
          ) : null}

          {failed ? (
            <View style={[StyleSheet.absoluteFill, styles.center]}>
              <Image source={require("../../assets/logo-mark.png")} style={styles.logo} resizeMode="contain" />
              <Text style={styles.title}>Can't reach Hosur Basket</Text>
              <Text style={styles.text}>Please check your internet connection and try again.</Text>
              {__DEV__ ? <Text style={styles.text}>{SITE}</Text> : null}
              <Pressable style={styles.button} onPress={restart} accessibilityRole="button">
                <Text style={styles.buttonText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>

      {/* Over the shop, which loads behind it meanwhile. */}
      {intro ? <Intro onDone={introDone} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: GREEN },
  page: { flex: 1, backgroundColor: "#fff" },
  center: { alignItems: "center", justifyContent: "center", backgroundColor: "#fff", padding: 24 },
  logo: { width: 120, height: 100 },
  gap: { marginTop: 24 },
  title: { marginTop: 20, fontSize: 18, fontWeight: "700", color: "#12261b" },
  text: { marginTop: 8, fontSize: 14, color: "#5b6b62", textAlign: "center" },
  button: { marginTop: 20, paddingHorizontal: 28, paddingVertical: 13, borderRadius: 999, backgroundColor: "#1b7a3a" },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
});
