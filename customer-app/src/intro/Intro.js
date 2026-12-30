import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Easing, Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import { Poppins_500Medium } from "@expo-google-fonts/poppins/500Medium";
import { Poppins_700Bold } from "@expo-google-fonts/poppins/700Bold";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Three welcome pages for customers, shown once: the first time the app is
// opened after it is installed. Swipe, or press Next. After the third one the
// pages fade away over the login page, which has been loading behind.

// The 2 is for the second design: phones that saw the first one see this too.
const SEEN = "hb.welcomeSeen2";

// null while the phone's storage is read, then true / false.
// In Expo (development) they show on every start, so they can be checked; the
// APK and the Play Store app show them once.
export function useIntro() {
  const [show, setShow] = useState(__DEV__ ? true : null);
  useEffect(() => {
    if (__DEV__) return;
    AsyncStorage.getItem(SEEN)
      .then((seen) => setShow(!seen))
      .catch(() => setShow(false));
  }, []);
  const done = () => {
    setShow(false);
    AsyncStorage.setItem(SEEN, "1").catch(() => {});
  };
  return [show, done];
}

const PAGES = [
  { key: "fresh", bg: require("../../assets/intro/glow.webp"), Art: FreshArt, title: "Freshness in every basket", text: "Vegetables, fruits and greens for your kitchen." },
  { key: "basket", bg: require("../../assets/intro/glow.webp"), Art: BagArt, title: "Everything you need in one basket", text: "Groceries, dairy, snacks and home needs." },
  { key: "door", bg: require("../../assets/intro/sky.webp"), Art: DoorArt, title: "Delivered to your doorstep", text: "Order in a few taps and track it all the way home." },
];

const timing = (v, toValue, duration, easing = Easing.inOut(Easing.sin), delay = 0) =>
  Animated.timing(v, { toValue, duration, easing, delay, useNativeDriver: true });
const mix = (v, from, to) => v.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
const fadeIn = (v) => v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] });
const pop = Easing.out(Easing.back(1.6));

// Goes 0 → 1 → 0 for ever.
function useSway(ms) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([timing(v, 1, ms), timing(v, 0, ms)]));
    loop.start();
    return () => loop.stop();
  }, [v, ms]);
  return v;
}

// 0 → 1 each time the page comes into view.
function useEnter(active, duration, easing, delay = 0) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return undefined;
    v.setValue(0);
    const run = timing(v, 1, duration, easing, delay);
    run.start();
    return () => run.stop();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

// The art was drawn on a page about 390 wide; `k` turns its measures into this
// phone's, made smaller on short phones so it always fits under the logo.
// `top` is the bottom of the logo and `h` where the title starts.

// 1. The basket lands on the shop's counter.
function FreshArt({ w, h, top, active }) {
  const drop = useEnter(active, 750, Easing.out(Easing.back(1.3)));
  const zoom = useSway(7000);
  const sway = useSway(1900);
  const k = Math.min(w / 393, (h - top - 12) / 330);
  const back = w * (460 / 393);
  return (
    <>
      <Animated.Image
        source={require("../../assets/intro/shop.webp")}
        style={{ position: "absolute", left: 0, bottom: 0, width: w, height: back, transform: [{ scale: mix(zoom, 1, 1.06) }] }}
      />
      <Animated.Image
        source={require("../../assets/intro/basket.webp")}
        style={{
          position: "absolute",
          left: (w - 354 * k) / 2,
          bottom: w * (38 / 393),
          width: 354 * k,
          height: 304 * k,
          opacity: fadeIn(drop),
          transform: [{ translateY: mix(drop, -h * 0.35, 0) }, { scale: mix(sway, 1, 1.018) }, { rotate: sway.interpolate({ inputRange: [0, 1], outputRange: ["-0.6deg", "0.6deg"] }) }],
        }}
      />
    </>
  );
}

// 2. The bag pops up, then the departments around it one after another. Their
// pictures are cut from the shop's own category pictures. They stand on a ring
// around the bag, 60 degrees apart; on short phones, where that would leave no
// room for the bag, there are three on each side.
const DEPARTMENTS = [
  { label: "Vegetables", image: require("../../assets/intro/vegetables.webp"), angle: 90, rows: [-1, 2] },
  { label: "Dairy", image: require("../../assets/intro/milk.webp"), angle: 30, rows: [1, 2] },
  { label: "Home Needs", image: require("../../assets/intro/home.webp"), angle: -30, rows: [1, 0] },
  { label: "Snacks", image: require("../../assets/intro/snacks.webp"), angle: -90, rows: [1, 1] },
  { label: "Fruits", image: require("../../assets/intro/fruits.webp"), angle: -150, rows: [-1, 0] },
  { label: "Groceries", image: require("../../assets/intro/groceries.webp"), angle: 150, rows: [-1, 1] },
];
const LABEL = 21; // height of a name under its circle
function BagArt({ w, h, top, active, medium }) {
  const bag = useEnter(active, 650, pop);
  const float = useSway(1500);
  const room = h - top;
  const ring = room >= 365;
  const size = ring ? Math.min(78, Math.max(62, room * 0.15)) : Math.min(62, room / 3 - LABEL - 6);
  const block = size + LABEL;
  const low = 24; // the ring may use some of the space above the title
  // As wide as the phone allows with the names clear of its edges.
  const radius = Math.min((w / 2 - 46) / Math.cos(Math.PI / 6), (room + low - block - 6) / 2);
  const centre = (room - low) / 2 + LABEL / 2; // of the ring, up from the bottom
  const k = Math.min(ring ? (2 * radius - block - 10) / 356 : (room - 14) / 356, (w - 2 * (size + 20)) / 222);
  const tall = 356 * k;
  const bottom = ring ? centre - radius + size / 2 + 5 : 8;
  const place = ({ angle, rows }) => {
    if (!ring) {
      const out = Math.min((222 * k) / 2 + (w - 222 * k) / 4, w / 2 - 46);
      return [w / 2 + rows[0] * out, bottom + 2 + (rows[1] * (room - 10 - block)) / 2];
    }
    const turn = (angle * Math.PI) / 180;
    return [w / 2 + radius * Math.cos(turn), centre + radius * Math.sin(turn) - size / 2 - LABEL];
  };
  return (
    <>
      <Image source={require("../../assets/intro/wood.webp")} style={{ position: "absolute", left: 0, bottom: bottom - w * 0.06, width: w, height: w * 0.24 }} resizeMode="stretch" />
      <Animated.Image
        source={require("../../assets/intro/bag.webp")}
        style={{
          position: "absolute",
          left: (w - 222 * k) / 2,
          bottom,
          width: 222 * k,
          height: tall,
          opacity: fadeIn(bag),
          transform: [{ translateY: mix(bag, 60, 0) }, { scale: mix(bag, 0.75, 1) }],
        }}
      />
      {DEPARTMENTS.map((d, i) => (
        <Department key={d.label} label={d.label} image={d.image} at={place(d)} i={i} size={size} float={float} active={active} medium={medium} />
      ))}
    </>
  );
}
function Department({ label, image, at: [middle, bottom], i, size, float, active, medium }) {
  const show = useEnter(active, 480, pop, 420 + i * 140);
  const width = 92; // room for the longest name
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: middle - width / 2,
        bottom,
        width,
        alignItems: "center",
        opacity: fadeIn(show),
        transform: [{ scale: mix(show, 0.3, 1) }, { translateY: mix(float, i % 2 ? -3 : 3, i % 2 ? 3 : -3) }],
      }}
    >
      <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}>
        <Image source={image} style={{ width: "100%", height: "100%" }} />
      </View>
      <Text style={[styles.label, medium]} numberOfLines={1} allowFontScaling={false}>
        {label}
      </Text>
    </Animated.View>
  );
}

// 3. The rider arrives, the way to the customer is drawn, and the pin drops.
const ROUTE = [[244, 409], [257, 406], [269, 401], [279, 394], [288, 384], [295, 372], [300, 359], [305, 345], [311, 331], [318, 317], [327, 305], [339, 293]];
const SPEED = [[26, 394, 35], [14, 413, 44], [25, 432, 30]];
function DoorArt({ w, h, top, active }) {
  const ride = useEnter(active, 1100, Easing.out(Easing.cubic));
  const route = useEnter(active, 900, Easing.linear, 850);
  const pin = useEnter(active, 650, Easing.out(Easing.bounce), 1650);
  const bump = useSway(170);
  const bob = useSway(750);
  const wind = useSway(320);
  const drift = useSway(9000);
  const k = Math.min(w / 380, (h - top - 8) / 440);
  const left = (w - 380 * k) / 2;
  const base = w * 0.035;
  const X = (x) => left + (x - 4) * k;
  const Y = (y) => base + (634 - y) * k; // up from the bottom
  const back = w * 1.08;
  return (
    <>
      <Animated.Image
        source={require("../../assets/intro/city.webp")}
        style={{ position: "absolute", left: -w * 0.04, bottom: -w * 0.04, width: back, height: back * (471 / 380), transform: [{ translateX: mix(drift, w * 0.035, -w * 0.035) }] }}
      />
      {SPEED.map(([x, y, length], i) => (
        <Animated.View
          key={y}
          style={{
            position: "absolute",
            left: X(x),
            bottom: Y(y),
            width: length * k,
            height: 4 * k,
            borderRadius: 2,
            backgroundColor: "#1F8F3A",
            opacity: Animated.multiply(ride, mix(wind, i % 2 ? 0.35 : 1, i % 2 ? 1 : 0.35)),
            transform: [{ translateX: mix(wind, i % 2 ? -7 : 5, i % 2 ? 5 : -7) }],
          }}
        />
      ))}
      {ROUTE.map(([x, y], i) => {
        const [x0, y0] = ROUTE[Math.max(0, i - 1)];
        const [x1, y1] = ROUTE[Math.min(ROUTE.length - 1, i + 1)];
        const from = i / (ROUTE.length + 1);
        return (
          <Animated.View
            key={x}
            style={{
              position: "absolute",
              left: X(x) - 4.5 * k,
              bottom: Y(y) - 2 * k,
              width: 9.5 * k,
              height: 4.4 * k,
              borderRadius: 3,
              backgroundColor: "#1A8A2A",
              opacity: route.interpolate({ inputRange: [from, from + 1 / (ROUTE.length + 1)], outputRange: [0, 1], extrapolate: "clamp" }),
              transform: [{ rotate: `${Math.atan2(y1 - y0, x1 - x0)}rad` }],
            }}
          />
        );
      })}
      <Animated.View
        style={{ position: "absolute", left: X(351) - 6 * k, bottom: Y(275) - 4.5 * k, width: 12 * k, height: 9 * k, borderRadius: 6 * k, backgroundColor: "#1A8A2A", opacity: pin, transform: [{ scale: mix(bob, 1, 0.75) }] }}
      />
      <Animated.Image
        source={require("../../assets/intro/pin.webp")}
        style={{
          position: "absolute",
          left: X(351) - 23 * k,
          bottom: Y(266),
          width: 46 * k,
          height: 67 * k,
          opacity: fadeIn(pin),
          transform: [{ translateY: mix(pin, -40 * k, 0) }, { translateY: mix(bob, 0, -5) }],
        }}
      />
      <Animated.Image
        source={require("../../assets/intro/rider.webp")}
        style={{
          position: "absolute",
          left: X(56),
          bottom: base,
          width: 314 * k,
          height: 342 * k,
          transform: [{ translateX: mix(ride, -w * 1.05, 0) }, { translateY: mix(bump, 0, -1.8) }],
        }}
      />
      {/* The page's white, curving up over the road. */}
      <View style={{ position: "absolute", left: -w * 1.5, bottom: -w * 4 + w * 0.015, width: w * 4, height: w * 4, borderRadius: w * 2, backgroundColor: "#FBFFF1" }} />
    </>
  );
}

// Every title and text is on one line. The sizes are the largest at which the
// longest ones fit, so all three pages match.
function Words({ w, title, text, active, bold, medium }) {
  const a = useEnter(active, 520, Easing.out(Easing.cubic), 180);
  const b = useEnter(active, 520, Easing.out(Easing.cubic), 320);
  const big = Math.min(26, (w - 28) / 18.6);
  const normal = Math.min(17, (w - 28) / 26.4);
  return (
    <>
      <Animated.Text
        style={[styles.title, bold, { fontSize: big, lineHeight: big * 1.45, opacity: a, transform: [{ translateY: mix(a, 24, 0) }] }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        allowFontScaling={false}
      >
        {title}
      </Animated.Text>
      <Animated.Text
        style={[styles.text, medium, { fontSize: normal, lineHeight: normal * 1.6, opacity: b, transform: [{ translateY: mix(b, 24, 0) }] }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        allowFontScaling={false}
      >
        {text}
      </Animated.Text>
    </>
  );
}

export default function Intro({ onDone }) {
  const { width: w, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [fonts] = useFonts({ Poppins_500Medium, Poppins_700Bold });
  const [index, setIndex] = useState(0);
  const pager = useRef(null);
  const x = useRef(new Animated.Value(0)).current;
  const leave = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  const logo = useEnter(true, 700, Easing.out(Easing.back(1.4)));
  const nudge = useSway(520);
  const wave = useSway(2600);

  const go = (i) => {
    pager.current?.scrollTo({ x: i * w, animated: true });
    setIndex(i);
  };
  const next = () => {
    if (index < PAGES.length - 1) {
      go(index + 1);
    } else if (!leaving.current) {
      leaving.current = true;
      timing(leave, 1, 380, Easing.in(Easing.quad)).start(onDone);
    }
  };

  // Phone's Back button: the page before, or out of the app from the first one.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (index > 0) go(index - 1);
      else BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  });

  const bold = fonts ? { fontFamily: "Poppins_700Bold" } : { fontWeight: "700" };
  const medium = fonts ? { fontFamily: "Poppins_500Medium" } : null;
  const small = height < 700 || w < 350;
  const footer = (small ? 112 : 128) + insets.bottom; // dots + button
  const words = small ? 92 : 112;
  const art = height - footer - words;
  const logoWidth = w * (small ? 0.68 : 0.86);
  const logoHeight = logoWidth * LOGO;
  const logoTop = insets.top + (small ? 8 : 20);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: mix(leave, 1, 0), transform: [{ scale: mix(leave, 1, 1.08) }] }]}>
      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / w))}
      >
        {PAGES.map(({ key, bg, Art, title, text }, i) => (
          <View key={key} style={{ width: w, height, overflow: "hidden" }} importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}>
            <Image source={bg} style={{ position: "absolute", width: w, height }} resizeMode="stretch" />
            <View style={{ height: art }}>
              <Art w={w} h={art} top={logoTop + logoHeight} active={i === index} medium={medium} />
            </View>
            <View style={[styles.words, { paddingTop: small ? 24 : 38 }]}>
              <Words w={w} title={title} text={text} active={i === index} bold={bold} medium={medium} />
            </View>
          </View>
        ))}
      </Animated.ScrollView>

      <Animated.Image
        source={require("../../assets/intro/logo.webp")}
        resizeMode="contain"
        style={{ position: "absolute", top: logoTop, left: (w - logoWidth) / 2, width: logoWidth, height: logoHeight, opacity: fadeIn(logo), transform: [{ translateY: mix(logo, -40, 0) }] }}
        accessibilityLabel="Hosur Basket"
      />

      <Animated.Image
        source={require("../../assets/intro/waves.webp")}
        resizeMode="stretch"
        style={{ position: "absolute", left: -w * 0.05, bottom: -12, width: w * 1.1, height: footer + 14, transform: [{ translateY: mix(wave, 0, 8) }, { translateX: mix(wave, -w * 0.03, w * 0.03) }] }}
      />
      <View style={[styles.footer, { height: footer, paddingBottom: insets.bottom + (small ? 16 : 22) }]} pointerEvents="box-none">
        <View style={[styles.dots, { marginBottom: small ? 14 : 18 }]}>
          {PAGES.map((p, i) => (
            <View key={p.key} style={styles.dot}>
              <Animated.View
                style={[
                  styles.dotOn,
                  { opacity: x.interpolate({ inputRange: [(i - 1) * w, i * w, (i + 1) * w], outputRange: [0, 1, 0], extrapolate: "clamp" }) },
                ]}
              />
            </View>
          ))}
        </View>
        <Pressable onPress={next} accessibilityRole="button" accessibilityLabel="Next" style={({ pressed }) => [styles.button, { width: w * 0.58 }, pressed && { opacity: 0.88 }]}>
          <Text style={[styles.buttonText, bold]} maxFontSizeMultiplier={1.1}>
            Next
          </Text>
          <Animated.View style={[styles.arrow, { transform: [{ translateX: mix(nudge, 0, 6) }] }]}>
            <View style={styles.arrowLine} />
            <View style={styles.arrowHead} />
          </Animated.View>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const LOGO = 0.2685; // height / width of logo.webp

const styles = StyleSheet.create({
  root: { backgroundColor: "#FFFFFF" },
  words: { alignItems: "center", paddingHorizontal: 12 },
  title: { color: "#0B5320", textAlign: "center" },
  text: { marginTop: 6, color: "#1B2A20", textAlign: "center" },
  circle: { borderWidth: 2, borderColor: "#6CC02C", backgroundColor: "#FFFFFF", overflow: "hidden" },
  label: { marginTop: 2, height: 19, fontSize: 12.5, lineHeight: 18, color: "#16251B", textAlign: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "flex-end" },
  dots: { flexDirection: "row", gap: 14 },
  dot: { width: 22, height: 12, borderRadius: 6, backgroundColor: "#A9D08F", overflow: "hidden" },
  dotOn: { flex: 1, backgroundColor: "#0B5A1E" },
  button: { height: 58, borderRadius: 29, borderWidth: 2, borderColor: "#E9FBD2", backgroundColor: "#0A6B1D", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 20, lineHeight: 28, color: "#FFFFFF" },
  arrow: { marginLeft: 12, width: 20, height: 16, justifyContent: "center" },
  arrowLine: { height: 2.6, width: 19, borderRadius: 2, backgroundColor: "#FFFFFF" },
  arrowHead: { position: "absolute", right: 1.5, width: 10, height: 10, borderTopWidth: 2.6, borderRightWidth: 2.6, borderColor: "#FFFFFF", transform: [{ rotate: "45deg" }] },
});
