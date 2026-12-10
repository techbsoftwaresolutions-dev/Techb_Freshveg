import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { Text } from "./AppText";
import { colors, radius, spacing } from "../theme";
import { TRACKING_PAGE } from "./trackingPage";

// The order on a map: the store, where it's going, and the delivery partner
// moving between them (their position comes from the delivery app while the
// order is with them).
//
// OpenStreetMap drawn by Leaflet in a WebView, the same map as the website.
// The Google map used before needs a paid-account API key built into the APK
// and shows nothing without one.

// The map tiles are refused unless the request says which site it is for.
const SITE = "https://hosurbasket.com";

export default function TrackingMap({ map, status }) {
  const web = useRef(null);
  const [ready, setReady] = useState(false);
  const data = JSON.stringify(map || {});

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.show(${data}); true;`);
  }, [ready, data]);

  const caption = map.rider
    ? status === "ARRIVED"
      ? "Your delivery partner is at your door"
      : "Your delivery partner is on the way"
    : "Live location appears once your order is out for delivery";

  return (
    <View style={styles.card}>
      <View style={styles.map}>
        <WebView
          ref={web}
          source={{ html: TRACKING_PAGE, baseUrl: SITE }}
          originWhitelist={["*"]}
          onMessage={(e) => e.nativeEvent.data === "ready" && setReady(true)}
          // Android may close the page in the background; load it again.
          onRenderProcessGone={() => {
            setReady(false);
            web.current?.reload();
          }}
          // The map credit links must not replace the map.
          onShouldStartLoadWithRequest={(req) => req.url.replace(/\/$/, "") === SITE || req.url.startsWith("about:")}
          setSupportMultipleWindows={false}
          nestedScrollEnabled
          scrollEnabled={false}
          style={styles.web}
        />
      </View>

      <View style={styles.foot}>
        <View style={[styles.dot, { backgroundColor: map.rider ? "#2f9e44" : colors.textFaint }]} />
        <Text style={styles.caption}>{caption}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  map: { width: "100%", height: 230, backgroundColor: "#eef3ea" },
  web: { flex: 1, backgroundColor: "transparent" },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: spacing.md, paddingVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  caption: { flex: 1, fontSize: 13, color: colors.text, fontWeight: "600" },
});
