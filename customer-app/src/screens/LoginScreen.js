import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, TextInput } from "../components/AppText";
import { useAuth } from "../context/AuthContext";
import { api } from "../api/client";
import { rupees } from "../theme";

// The app opens here until the customer signs in (see RootNavigator): the
// same welcome screen as the website's phone view — sky, leaves, basket, the
// title and three promises, then the Login / Sign Up card on a green hill.
// Signing in swaps the whole navigator to the shop, so nothing navigates away
// from here by hand.

const GREEN = "#2f9a1f";
const GREEN_DARK = "#1f7a15";
const INK = "#121812";
const MUTED = "#5a625c";
const SITE = (Constants.expoConfig?.extra?.webBaseUrl || "https://hosurbasket.com").replace(/\/+$/, "");

// The hill fades from grass green to near white in small steps (no gradient
// library in the app), like the website's gradient.
const HILL = [
  "#67b52b", "#72bb33", "#7dc13b", "#88c744", "#93cc50", "#9fd25d", "#aad76b", "#b6dd7a",
  "#c1e28a", "#cbe79a", "#d5ecab", "#def0bb", "#e6f4cb", "#edf7da", "#f3fae7", "#f9fcf3", "#ffffff",
];

const SKY = ["#d7ecfb", "#dbeefb", "#dff0fc", "#e3f2fc", "#e7f4fc", "#ebf5fd", "#eff7fd", "#f3f9fe", "#f7fbfe", "#fbfdff"];

const CHIPS = [
  { icon: "flash", color: "#f5b400", label: "Fast\nDelivery" },
  { icon: "leaf", color: "#43a047", label: "Farm\nFresh" },
  { icon: "shield-checkmark", color: "#2e9b3a", label: "Trusted\nQuality" },
];

export default function LoginScreen() {
  const { requestOtp, verifyOtp } = useAuth();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const small = height < 700;

  // Only Login now: the number, then the code. A first login creates the
  // account. (The Sign Up form below is kept but never shown.)
  const [mode] = useState("login");
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [refOpen, setRefOpen] = useState(false);
  const [refCode, setRefCode] = useState("");
  const [refInfo, setRefInfo] = useState(null);
  const [devCode, setDevCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);

  const timer = useRef(null);
  useEffect(() => () => clearInterval(timer.current), []);

  const signup = mode === "signup";

  // Check a typed referral code, the same way the website does.
  useEffect(() => {
    const value = refCode.trim();
    if (value.length < 4) {
      setRefInfo(null);
      return undefined;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .get(`/referrals/validate/${encodeURIComponent(value)}`)
        .then((data) => live && setRefInfo(data))
        .catch(() => live && setRefInfo({ valid: false }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [refCode]);

  function startCountdown(seconds) {
    setSecondsLeft(seconds);
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          clearInterval(timer.current);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
  }

  async function sendOtp() {
    if (phone.length !== 10 || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await requestOtp(phone);
      // Outside production the API returns the code, so the app is usable
      // before an SMS provider is connected.
      setDevCode(data.devCode || null);
      setCode(data.devCode || "");
      setStep("code");
      startCountdown(data.expiresInSeconds ? Math.min(30, data.expiresInSeconds) : 30);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      await verifyOtp(
        phone,
        code,
        signup ? name.trim() : "",
        signup && refInfo?.valid ? refCode.trim() : "",
        signup && /^\S+@\S+\.\S+$/.test(email.trim()) ? email.trim() : ""
      );
      // The navigator sees the session and opens the shop.
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const hillTop = small ? 270 : 318;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />

      {/* the sky: a soft blue that whitens downwards */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {SKY.map((color) => (
          <View key={color} style={[styles.sky, { height: 36, backgroundColor: color }]} />
        ))}
        <View style={[styles.sky, { flex: 1, backgroundColor: "#ffffff" }]} />
      </View>

      {/* the green hill the card sits on */}
      <View
        pointerEvents="none"
        style={[styles.hill, { top: hillTop, left: -width * 0.25, width: width * 1.5, borderTopLeftRadius: width * 0.75, borderTopRightRadius: width * 0.75 }]}
      >
        {HILL.map((color, i) => (
          <View key={color} style={[styles.hillBand, { backgroundColor: color, height: i === HILL.length - 1 ? undefined : 14, flex: i === HILL.length - 1 ? 1 : undefined }]} />
        ))}
      </View>

      <Image source={require("../../assets/login-art/leaves.png")} style={styles.leaves} resizeMode="contain" />
      <Image
        source={require("../../assets/login-art/basket.png")}
        style={[styles.basket, { top: small ? 110 : 150 }]}
        resizeMode="contain"
      />
      <Image
        source={require("../../assets/login-art/ground.png")}
        style={[styles.ground, { width, height: Math.min(130, width * 0.23) }]}
        resizeMode="cover"
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + (small ? 10 : 18), paddingBottom: insets.bottom + (small ? 70 : 110) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* the title block */}
          <View style={styles.hero}>
            <View style={[styles.logo, small && styles.logoSmall]}>
              <Image
                source={require("../../assets/logo-mark.png")}
                style={small ? styles.logoImgSmall : styles.logoImg}
                resizeMode="contain"
              />
            </View>
            <Text style={[styles.titleSmall, small && { fontSize: 21 }]}>Welcome to</Text>
            <View style={styles.titleRow}>
              <Text style={[styles.titleBig, small && { fontSize: 32 }]}>
                Hosur <Text style={[styles.titleBig, styles.titleGreen, small && { fontSize: 32 }]}>Basket</Text>
              </Text>
              <Ionicons name="leaf" size={small ? 24 : 30} color="#3fae2a" style={styles.titleLeaf} />
            </View>
            <View style={styles.taglineRow}>
              <Text style={styles.tagline}>Fresh Groceries at Your </Text>
              <View>
                <Text style={styles.tagline}>Doorstep</Text>
                <View style={styles.underline} />
              </View>
            </View>

            <View style={[styles.chips, small && { marginTop: 14 }]}>
              {CHIPS.map((chip) => (
                <View key={chip.icon} style={[styles.chip, small && { paddingVertical: 8 }]}>
                  <Ionicons name={chip.icon} size={24} color={chip.color} />
                  <Text style={styles.chipText}>{chip.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* the card */}
          <View style={[styles.card, small && { marginTop: 14, paddingTop: 16 }]}>
            {step === "phone" ? (
              <View style={styles.tabOne}>
                <View style={[styles.tab, styles.tabOn, { borderRadius: 16 }]}>
                  <Text style={[styles.tabText, styles.tabTextOn, { fontSize: 21, fontWeight: "700" }]}>Login</Text>
                  <View style={styles.tabMark} />
                </View>
              </View>
            ) : (
              <View style={[styles.cardHead, small && { marginBottom: 12 }]}>
                <Text style={styles.cardTitle}>Enter your code</Text>
                <Text style={styles.cardSub}>{`We sent a 6-digit code to +91 ${phone}.`}</Text>
              </View>
            )}

            {error ? (
              <View style={styles.error}>
                <Ionicons name="alert-circle" size={18} color="#b42318" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {step === "phone" ? (
              <>
                {signup ? (
                  <>
                    <Text style={styles.fieldLabel}>
                      Full name <Text style={styles.req}>*</Text>
                    </Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="person-outline" size={20} color="#3d453f" />
                      <TextInput
                        value={name}
                        onChangeText={(text) => setName(text.slice(0, 60))}
                        placeholder="Your name"
                        placeholderTextColor="#9aa29c"
                        autoCapitalize="words"
                        autoComplete="name"
                        textContentType="name"
                        style={styles.inputRowText}
                      />
                    </View>
                    <Text style={styles.fieldLabel}>
                      Mobile number <Text style={styles.req}>*</Text>
                    </Text>
                  </>
                ) : null}
                <View style={[styles.phone, signup && styles.phoneSignup]}>
                  <View style={styles.prefix}>
                    <Text style={styles.prefixText}>+91</Text>
                  </View>
                  <Ionicons name="call-outline" size={21} color="#3d453f" style={{ marginLeft: 12 }} />
                  <TextInput
                    value={phone}
                    onChangeText={(text) => setPhone(text.replace(/\D/g, "").slice(0, 10))}
                    placeholder="10-digit mobile number"
                    placeholderTextColor="#9aa29c"
                    keyboardType="number-pad"
                    textContentType="telephoneNumber"
                    autoComplete="tel"
                    maxLength={10}
                    returnKeyType="go"
                    onSubmitEditing={sendOtp}
                    style={styles.phoneInput}
                    accessibilityLabel="Mobile number"
                  />
                </View>

                {signup ? (
                  <>
                    <Text style={styles.fieldLabel}>
                      Email <Text style={styles.refOptional}>(optional)</Text>
                    </Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="mail-outline" size={20} color="#3d453f" />
                      <TextInput
                        value={email}
                        onChangeText={(text) => setEmail(text.trim().slice(0, 120))}
                        placeholder="you@example.com"
                        placeholderTextColor="#9aa29c"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="email"
                        textContentType="emailAddress"
                        style={styles.inputRowText}
                      />
                    </View>
                    <View style={styles.refField}>
                      <Pressable
                        style={styles.refToggle}
                        onPress={() => setRefOpen((v) => !v)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: refOpen }}
                      >
                        <Ionicons name="pricetag-outline" size={22} color="#1b6b22" />
                        <Text style={styles.refToggleText}>
                          Have a referral code? <Text style={styles.refOptional}>(optional)</Text>
                        </Text>
                        <Ionicons
                          name={refOpen ? "chevron-up" : "chevron-down"}
                          size={18}
                          color="#1b6b22"
                          style={{ marginLeft: "auto" }}
                        />
                      </Pressable>
                      {refOpen ? (
                        <View style={{ marginTop: 10 }}>
                          <TextInput
                            value={refCode}
                            onChangeText={(text) => setRefCode(text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))}
                            placeholder="Friend's code"
                            placeholderTextColor="#9aa29c"
                            autoCapitalize="characters"
                            autoCorrect={false}
                            autoFocus={!refCode}
                            style={styles.refInput}
                            accessibilityLabel="Referral code"
                          />
                          {refInfo?.valid ? (
                            <Text style={styles.refOk}>
                              Invited by {refInfo.referrerName} — you get {rupees(refInfo.friendReward)} after your first
                              delivered order
                              {refInfo.minFirstOrderValue ? ` of ${rupees(refInfo.minFirstOrderValue)} or more` : ""}.
                            </Text>
                          ) : refInfo && refCode.trim().length >= 4 ? (
                            <Text style={styles.refBad}>This code isn't valid. You can still continue without it.</Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </>
                ) : (
                  <View style={{ height: 22 }} />
                )}

                <GreenButton
                  label={busy ? "Sending code…" : signup ? "Create account" : "Continue"}
                  busy={busy}
                  disabled={phone.length !== 10 || (signup && name.trim().length < 2)}
                  onPress={sendOtp}
                />
                <Text style={styles.terms}>
                  By continuing you agree to our{" "}
                  <Text style={styles.termsLink} onPress={() => Linking.openURL(`${SITE}/terms`)}>
                    Terms &amp; Conditions
                  </Text>
                </Text>
              </>
            ) : (
              <>
                <Pressable
                  onPress={() => {
                    setStep("phone");
                    setError("");
                  }}
                  style={{ alignSelf: "flex-start", marginBottom: 10 }}
                >
                  <Text style={styles.link}>← Change number</Text>
                </Pressable>

                {devCode ? (
                  <View style={styles.devNote}>
                    <Text style={styles.devNoteText}>Development mode — your code is {devCode}</Text>
                  </View>
                ) : null}

                <TextInput
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/\D/g, "").slice(0, 6))}
                  placeholder="······"
                  placeholderTextColor="#b5bbb6"
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="sms-otp"
                  autoFocus
                  maxLength={6}
                  returnKeyType="go"
                  onSubmitEditing={verify}
                  style={styles.codeInput}
                  accessibilityLabel="One-time code"
                />

                <View style={{ height: 14 }} />
                <GreenButton
                  label={busy ? "Verifying…" : "Verify & continue"}
                  busy={busy}
                  disabled={code.length !== 6}
                  onPress={verify}
                />

                <Pressable
                  onPress={secondsLeft > 0 ? undefined : sendOtp}
                  disabled={secondsLeft > 0}
                  style={{ marginTop: 16, alignSelf: "center" }}
                >
                  <Text style={secondsLeft > 0 ? styles.resendWait : styles.link}>
                    {secondsLeft > 0 ? `Resend code in ${secondsLeft}s` : "Resend code"}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function GreenButton({ label, busy, disabled, onPress }) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      style={({ pressed }) => [styles.btn, off && styles.btnOff, pressed && !off && { opacity: 0.9 }]}
    >
      <View style={styles.btnShine} />
      {busy ? <ActivityIndicator color="#fff" style={{ marginRight: 10 }} /> : null}
      <Text style={styles.btnText}>{label}</Text>
      {busy ? null : <Ionicons name="arrow-forward" size={22} color="#fff" style={{ marginLeft: 12 }} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  sky: { width: "100%" },
  hill: { position: "absolute", bottom: 0, overflow: "hidden" },
  hillBand: { width: "100%" },
  leaves: { position: "absolute", left: 0, top: 0, width: 170, height: 92 },
  basket: { position: "absolute", right: -60, width: 240, height: 158, opacity: 0.45 },
  ground: { position: "absolute", left: 0, bottom: 0 },

  content: { flexGrow: 1, paddingHorizontal: 8, alignItems: "center" },

  hero: { width: "100%", alignItems: "center" },
  logo: {
    width: 80,
    height: 80,
    borderRadius: 22,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1e5a28",
    shadowOpacity: 0.16,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  logoSmall: { width: 64, height: 64, borderRadius: 18 },
  logoImg: { width: 58, height: 48 },
  logoImgSmall: { width: 46, height: 38 },
  titleSmall: { marginTop: 12, fontSize: 24, fontWeight: "800", color: "#0f4a22", letterSpacing: -0.2 },
  titleRow: { flexDirection: "row", alignItems: "flex-start" },
  titleBig: { fontSize: 38, lineHeight: 46, fontWeight: "800", color: "#0f4a22", letterSpacing: -0.6 },
  titleGreen: { color: "#3a9e1e" },
  titleLeaf: { marginLeft: -4, marginTop: -10 },
  taglineRow: { flexDirection: "row", alignItems: "flex-start", marginTop: 6 },
  tagline: { fontSize: 15, fontWeight: "600", color: "#121a12" },
  underline: {
    position: "absolute",
    left: -4,
    right: -6,
    bottom: -4,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#f5b400",
    transform: [{ rotate: "-2deg" }],
  },
  chips: { flexDirection: "row", gap: 10, marginTop: 20 },
  chip: {
    width: 96,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 6,
    borderRadius: 18,
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    shadowColor: "#1e5a28",
    shadowOpacity: 0.1,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  chipText: { marginTop: 5, fontSize: 12.5, lineHeight: 15, fontWeight: "600", color: "#1a5b25", textAlign: "center" },

  card: {
    width: "100%",
    maxWidth: 600,
    marginTop: 22,
    paddingTop: 20,
    paddingHorizontal: 18,
    paddingBottom: 24,
    borderRadius: 28,
    backgroundColor: "#fff",
    shadowColor: "#1e5a28",
    shadowOpacity: 0.16,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
    elevation: 10,
  },
  tabs: {
    flexDirection: "row",
    alignSelf: "center",
    width: "100%",
    maxWidth: 360,
    marginBottom: 18,
    borderRadius: 999,
    backgroundColor: "#f0f1f0",
  },
  tab: { flex: 1, height: 46, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  tabOn: {
    backgroundColor: GREEN,
    shadowColor: "#1e781e",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  tabText: { fontSize: 16, fontWeight: "600", color: "#4a524c" },
  tabTextOn: { color: "#fff" },
  tabMark: { position: "absolute", bottom: -9, width: 40, height: 5, borderRadius: 4, backgroundColor: GREEN },

  cardHead: { alignItems: "center", marginBottom: 18 },
  tabOne: { alignSelf: "stretch", height: 58, marginBottom: 24 }, // as big as the phone box
  cardTitle: { fontSize: 22, fontWeight: "700", color: INK, textAlign: "center" },
  cardSub: { marginTop: 6, fontSize: 14, lineHeight: 20, color: MUTED, textAlign: "center" },

  error: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: "#fef3f2",
  },
  errorText: { flex: 1, fontSize: 13.5, color: "#b42318" },

  phone: {
    flexDirection: "row",
    alignItems: "center",
    height: 58,
    borderWidth: 1.5,
    borderColor: "#2f8f24",
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#fff",
  },
  prefix: {
    height: "100%",
    paddingHorizontal: 14,
    justifyContent: "center",
    backgroundColor: "#f4f7f1",
    borderRightWidth: 1,
    borderRightColor: "#e1e8dc",
  },
  prefixText: { fontSize: 16, fontWeight: "700", color: INK },
  phoneInput: { flex: 1, height: "100%", paddingHorizontal: 10, fontSize: 16, color: INK, letterSpacing: 0.3 },

  refField: { marginTop: 14, marginBottom: 18 },
  fieldLabel: { fontSize: 13, fontWeight: "600", color: INK, marginBottom: 6 },
  req: { color: "#b42318" },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 50,
    borderWidth: 1.5,
    borderColor: "#d5dcd3",
    borderRadius: 14,
    paddingLeft: 14,
    marginBottom: 12,
    backgroundColor: "#fff",
  },
  inputRowText: { flex: 1, height: "100%", paddingHorizontal: 10, fontSize: 15, color: INK },
  phoneSignup: { height: 50, borderRadius: 14 },
  refToggle: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  refToggleText: { fontSize: 15.5, fontWeight: "500", color: "#1b6b22" },
  refLabel: { fontSize: 13.5, fontWeight: "600", color: INK, marginBottom: 6 },
  refOptional: { fontWeight: "400", color: MUTED },
  refInput: {
    height: 50,
    borderWidth: 1,
    borderColor: "#d5dcd3",
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 15,
    color: INK,
    backgroundColor: "#fff",
  },
  refOk: { marginTop: 6, fontSize: 12.5, lineHeight: 18, color: "#1b6b22" },
  refBad: { marginTop: 6, fontSize: 12.5, color: "#b42318" },

  btn: {
    height: 56,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: GREEN_DARK,
    shadowColor: "#1e781e",
    shadowOpacity: 0.3,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  btnShine: { position: "absolute", top: 0, left: 0, right: 0, height: "50%", backgroundColor: "#3aa424", opacity: 0.55 },
  btnOff: { opacity: 0.55, elevation: 0, shadowOpacity: 0 },
  btnText: { fontSize: 18, fontWeight: "700", color: "#fff" },

  terms: { marginTop: 14, fontSize: 12.5, color: "#8a918b", textAlign: "center" },
  termsLink: { color: GREEN_DARK, fontWeight: "600" },

  link: { fontSize: 14, fontWeight: "700", color: GREEN_DARK },
  resendWait: { fontSize: 14, color: MUTED },
  devNote: { padding: 10, borderRadius: 12, backgroundColor: "#eef6ff", marginBottom: 12 },
  devNoteText: { fontSize: 13, color: "#1d4ed8" },
  codeInput: {
    height: 64,
    borderWidth: 1.5,
    borderColor: "#2f8f24",
    borderRadius: 18,
    textAlign: "center",
    fontSize: 26,
    letterSpacing: 12,
    fontWeight: "700",
    color: INK,
    marginBottom: 12,
  },
});
