import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Easing, Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import { Poppins_500Medium } from "@expo-google-fonts/poppins/500Medium";
import { Poppins_700Bold } from "@expo-google-fonts/poppins/700Bold";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Three welcome pages for customers, shown once: the first time the app is
// opened after it is installed. Swipe, or press the button. Skip and the last
// button open the shop, which has been loading behind.
// The pictures are the shop's own (website banners, login page, categories).

const SEEN = "hb.welcomeSeen";

// null while the phone's storage is read, then true / false.
export function useIntro() {
  const [show, setShow] = useState(null);
  useEffect(() => {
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

const GREEN = "#14652b";
const PAGES = [
  { key: "fresh", bg: "#F7EED9", Art: FreshArt, title: "Fresh from the market,\nevery single day", text: "Vegetables, fruits and greens\nfor your kitchen." },
  { key: "basket", bg: "#E3F3DF", Art: BasketsArt, title: "Everything you need\nin one basket", text: "Groceries, dairy, snacks and home needs, with combo offers to save more." },
  { key: "door", bg: "#DDF0F4", Art: DoorArt, title: "Delivered to\nyour doorstep", text: "Order in a few taps and track it\nall the way home." },
];

const timing = (v, toValue, duration, easing = Easing.inOut(Easing.sin)) => Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });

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

// 1. The market basket on a warm glow, under the leaves.
function FreshArt({ w, h }) {
  const sway = useSway(2200);
  const width = Math.min(w * 1.04, h * 1.25);
  return (
    <>
      <View style={[styles.round, { width: w * 0.86, height: w * 0.86, borderRadius: w, left: w * 0.07, bottom: -w * 0.16, backgroundColor: "#FBE3A6" }]} />
      <Animated.Image
        source={require("../../assets/intro/fresh.webp")}
        resizeMode="contain"
        style={{
          position: "absolute",
          left: (w - width) / 2,
          bottom: h * 0.1,
          width,
          height: width * 0.5,
          transform: [{ translateY: sway.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }],
        }}
      />
    </>
  );
}

// 2. Four of the shop's departments, popping in one after another.
const TILES = [
  { key: "grocery", image: require("../../assets/intro/grocery.webp"), turn: "-3deg" },
  { key: "dairy", image: require("../../assets/intro/dairy.webp"), turn: "3deg", down: true },
  { key: "snacks", image: require("../../assets/intro/snacks.webp"), turn: "-2deg" },
  { key: "household", image: require("../../assets/intro/household.webp"), turn: "2deg", down: true },
];
function BasketsArt({ w, h, top, active }) {
  const pops = useRef(TILES.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (!active) return;
    Animated.stagger(110, pops.map((v) => timing(v, 1, 420, Easing.out(Easing.back(1.5))))).start();
  }, [active, pops]);
  const size = Math.min(w * 0.41, (h * 0.94 - top - 40) / 2); // fits under the name
  return (
    <View style={[styles.tiles, { width: size * 2 + 14, left: (w - size * 2 - 14) / 2, bottom: h * 0.06 }]}>
      {TILES.map((tile, i) => (
        <Animated.View
          key={tile.key}
          style={[
            styles.tile,
            { width: size, height: size, marginTop: tile.down ? 16 : 0, marginBottom: tile.down ? 0 : 16 },
            { opacity: pops[i], transform: [{ scale: pops[i].interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }, { rotate: tile.turn }] },
          ]}
        >
          <Image source={tile.image} style={styles.tileImage} />
        </Animated.View>
      ))}
    </View>
  );
}

// 3. The order on its way over the hills to the customer's pin.
function DoorArt({ w, h, active }) {
  const ride = useRef(new Animated.Value(0)).current;
  const bump = useSway(260);
  const pin = useSway(700);
  useEffect(() => {
    if (!active) return;
    ride.setValue(0);
    timing(ride, 1, 1300, Easing.out(Easing.cubic)).start();
  }, [active, ride]);
  const sw = Math.min(w * 0.52, h * 0.52);
  const ground = h * 0.17;
  const rw = w - sw - w * 0.1;
  return (
    <>
      <View style={[styles.round, { width: w * 0.24, height: w * 0.24, borderRadius: w, right: w * 0.12, top: h * 0.28, backgroundColor: "#FFD76A" }]} />
      <View style={[styles.round, { width: w * 1.1, height: w * 0.9, borderRadius: w, left: -w * 0.5, bottom: -w * 0.56, backgroundColor: "#A9D87A" }]} />
      <View style={[styles.round, { width: w * 1.2, height: w * 0.9, borderRadius: w, right: -w * 0.55, bottom: -w * 0.6, backgroundColor: "#8CC760" }]} />
      <View style={[styles.round, { left: 0, right: 0, bottom: 0, height: ground, backgroundColor: "#5E9F2E" }]} />
      <Animated.Image
        source={require("../../assets/intro/route.webp")}
        resizeMode="contain"
        style={{
          position: "absolute",
          right: w * 0.05,
          bottom: ground + 6,
          width: rw,
          height: (rw * 200) / 426,
          opacity: ride.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0, 1] }),
          transform: [{ translateY: pin.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }],
        }}
      />
      <Animated.Image
        source={require("../../assets/intro/scooter.webp")}
        resizeMode="contain"
        style={{
          position: "absolute",
          left: w * 0.04,
          bottom: ground - 10,
          width: sw,
          height: (sw * 235) / 302,
          transform: [
            { translateX: ride.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.7, 0] }) },
            { translateY: bump.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) },
          ],
        }}
      />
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
  const last = index === PAGES.length - 1;

  const go = (i) => {
    pager.current?.scrollTo({ x: i * w, animated: true });
    setIndex(i);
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
  const footer = 128 + insets.bottom; // dots + button
  const sheet = Math.max(height * 0.25, 176); // title + text
  const art = height - footer - sheet;
  const nameTop = insets.top + (height < 700 ? 48 : 62); // the Hosur Basket name

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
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
          <View key={key} style={{ width: w, height }} importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}>
            <View style={{ height: art + 30, backgroundColor: bg, overflow: "hidden" }}>
              <Image source={require("../../assets/intro/leaves.webp")} style={{ position: "absolute", left: 0, top: 0, width: w * 0.44, height: w * 0.44 * (340 / 630) }} />
              <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: art }}>
                <Art w={w} h={art} top={nameTop + 46} active={i === index} />
              </View>
            </View>
            <View style={[styles.sheet, { height: sheet + 30 }]}>
              <Text style={[styles.title, bold]} maxFontSizeMultiplier={1.1}>
                {title}
              </Text>
              <Text style={[styles.text, medium]} maxFontSizeMultiplier={1.15}>
                {text}
              </Text>
            </View>
          </View>
        ))}
      </Animated.ScrollView>

      <Image
        source={require("../../assets/intro/wordmark.webp")}
        resizeMode="contain"
        style={[styles.wordmark, { top: nameTop, left: w * 0.2, width: w * 0.6 }]}
        accessibilityLabel="Hosur Basket"
      />
      {last ? null : (
        <Pressable onPress={onDone} hitSlop={10} style={[styles.skip, { top: insets.top + 10 }]} accessibilityRole="button">
          <Text style={[styles.skipText, medium]} maxFontSizeMultiplier={1.1}>
            Skip
          </Text>
        </Pressable>
      )}

      <View style={[styles.footer, { height: footer, paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.dots}>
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
        <Pressable
          onPress={() => (last ? onDone() : go(index + 1))}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && { opacity: 0.88 }]}
        >
          <Text style={[styles.buttonText, bold]} maxFontSizeMultiplier={1.1}>
            {last ? "Start shopping" : "Next"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: "#FFFFFF" },
  round: { position: "absolute" },
  tiles: { position: "absolute", flexDirection: "row", flexWrap: "wrap", gap: 14, rowGap: 0 },
  tile: { borderRadius: 24, backgroundColor: "#FFFFFF", padding: 5, elevation: 5, shadowColor: "#0A2A14", shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  tileImage: { width: "100%", height: "100%", borderRadius: 20 },
  sheet: { marginTop: -30, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: "#FFFFFF", paddingHorizontal: 28, paddingTop: 28, alignItems: "center" },
  title: { fontSize: 25, lineHeight: 33, color: "#0F3F1D", textAlign: "center" },
  text: { marginTop: 10, fontSize: 15, lineHeight: 23, color: "#5B6B62", textAlign: "center", maxWidth: 330 },
  wordmark: { position: "absolute", height: 46 },
  skip: { position: "absolute", right: 18, height: 38, paddingHorizontal: 18, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.85)", alignItems: "center", justifyContent: "center" },
  skipText: { fontSize: 14, color: GREEN },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 24, justifyContent: "flex-end" },
  dots: { flexDirection: "row", justifyContent: "center", gap: 8, marginBottom: 20 },
  dot: { width: 22, height: 6, borderRadius: 3, backgroundColor: "#DDE6DF", overflow: "hidden" },
  dotOn: { flex: 1, backgroundColor: GREEN },
  button: { height: 54, borderRadius: 27, backgroundColor: GREEN, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 16.5, color: "#FFFFFF" },
});
