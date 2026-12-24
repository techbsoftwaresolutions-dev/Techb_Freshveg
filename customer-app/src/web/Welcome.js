import React from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const GREEN = "#1b7a3a";
const DEEP = "#0f4a23";

const FEATURES = [
  { icon: "moped-outline", label: "Fast\nDelivery" },
  { icon: "food-apple-outline", label: "Farm Fresh\nProduce" },
  { icon: "check-decagram-outline", label: "Quality\nAssured" },
];

// The first screen of a new install: what the shop is, and two ways in.
// Shown once; WebShell remembers that it was seen.
export default function Welcome({ onStart, onLogin }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: 12, paddingBottom: insets.bottom + 16 }]}>
      <ScrollView contentContainerStyle={styles.body} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={styles.brand}>
          <Image source={require("../../assets/logo-horizontal.png")} style={styles.logo} resizeMode="contain" />
          <View style={styles.local}>
            <Ionicons name="location-sharp" size={17} color={GREEN} />
            <Text style={styles.localText}>Hosur Local Delivery</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <View style={styles.wave} />
          <Text style={styles.title}>Fresh Vegetables,{"\n"}Fruits, Groceries{"\n"}& More</Text>
          <Text style={styles.sub}>Daily essentials delivered{"\n"}fresh to your doorstep{"\n"}in Hosur.</Text>
          <Image source={require("../../assets/login-art/basket.png")} style={styles.basket} resizeMode="cover" />
        </View>

        <View style={styles.features}>
          {FEATURES.map((f) => (
            <View key={f.icon} style={styles.feature}>
              <MaterialCommunityIcons name={f.icon} size={30} color={GREEN} />
              <Text style={styles.featureText}>{f.label}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.actions}>
        <Pressable onPress={onStart} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.primaryText}>Get Started</Text>
        </Pressable>
        <Pressable onPress={onLogin} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.secondaryText}>Login / Sign Up</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFillObject, backgroundColor: "#fff", zIndex: 10 },
  body: { flexGrow: 1 },
  brand: { alignItems: "center", paddingHorizontal: 24 },
  logo: { width: 230, height: 72 },
  local: { flexDirection: "row", alignItems: "center", marginTop: 6 },
  localText: { marginLeft: 5, fontSize: 15, fontWeight: "600", color: "#1d2a21" },
  hero: { marginTop: 22, paddingHorizontal: 24, paddingTop: 34, minHeight: 330, overflow: "hidden" },
  wave: {
    position: "absolute", left: -60, right: -60, top: 0, bottom: 0,
    backgroundColor: "#eef7f0", borderTopLeftRadius: 260, borderTopRightRadius: 200,
  },
  title: { fontSize: 29, lineHeight: 35, fontWeight: "800", color: "#13221a", letterSpacing: -0.5, zIndex: 1 },
  sub: { marginTop: 12, fontSize: 15, lineHeight: 21, color: "#4b5a50", width: "55%", zIndex: 1 },
  basket: {
    position: "absolute", right: -30, bottom: 0, width: 260, height: 175,
    borderTopLeftRadius: 90, borderBottomLeftRadius: 24,
  },
  features: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: 16, paddingVertical: 22 },
  feature: { alignItems: "center", flex: 1 },
  featureText: { marginTop: 6, fontSize: 13, fontWeight: "600", textAlign: "center", color: "#1d2a21", lineHeight: 17 },
  actions: { paddingHorizontal: 24, paddingTop: 6 },
  primary: { height: 54, borderRadius: 16, backgroundColor: GREEN, alignItems: "center", justifyContent: "center", elevation: 3 },
  primaryText: { color: "#fff", fontSize: 18, fontWeight: "700" },
  secondary: { marginTop: 12, height: 52, borderRadius: 16, borderWidth: 1.5, borderColor: "#c9d3cc", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  secondaryText: { color: DEEP, fontSize: 17, fontWeight: "700" },
  pressed: { opacity: 0.85 },
});
