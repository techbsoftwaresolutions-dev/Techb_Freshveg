// A customer deleting their own account (Google Play requires this to be
// possible from the app and from a web link).
//
// Orders can't be removed with the account: invoices and tax records must be
// kept, and they already hold their own snapshot of the delivery address. So
// the account is anonymised instead: every personal detail on it is erased,
// it can never sign in again, and the phone number is freed so signing up
// with it later starts a brand-new, empty account.
const crypto = require("node:crypto");
const ApiError = require("../../core/ApiError");
const User = require("./user.model");

const OPEN_ORDER = { $nin: ["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"] };

/** What stands in the way of deleting this account right now, if anything. */
async function check(userId) {
  const Order = require("../orders/order.model");
  const user = await User.findById(userId);
  if (!user || user.status === "deleted") throw ApiError.notFound("Account not found");
  if (user.role !== "customer") throw ApiError.forbidden("Only customer accounts can be deleted here");

  const openOrders = await Order.countDocuments({ customer: user._id, status: OPEN_ORDER });
  const blockers = [];
  if (openOrders) {
    blockers.push(
      `You have ${openOrders} order${openOrders === 1 ? "" : "s"} still in progress. You can delete your account once ${openOrders === 1 ? "it is" : "they are"} delivered, cancelled or refunded.`
    );
  }
  // Wallet money is the customer's: it is not thrown away with the account.
  if (user.walletBalance > 0) {
    blockers.push(
      `Your wallet has ₹${(user.walletBalance / 100).toFixed(2)}. Use it on an order, or contact us to have it refunded, before deleting your account.`
    );
  }

  return {
    canDelete: blockers.length === 0,
    blockers,
    openOrders,
    walletBalance: user.walletBalance,
    loyaltyPoints: user.loyaltyPoints,
  };
}

// Real Indian mobile numbers start with 6–9, so one starting with 0 can never
// belong to anybody, and the (phone, role) unique index still holds.
async function placeholderPhone() {
  for (let i = 0; i < 10; i += 1) {
    const phone = `0${crypto.randomInt(0, 1e9).toString().padStart(9, "0")}`;
    if (!(await User.exists({ phone }))) return phone;
  }
  throw new Error("Could not pick a placeholder number");
}

async function deleteAccount(userId, { reason = "" } = {}) {
  const status = await check(userId);
  if (!status.canDelete) throw ApiError.badRequest(status.blockers.join(" "));

  const user = await User.findById(userId);

  // Loyalty points have no cash value (Terms §6); they lapse, through the ledger.
  if (user.loyaltyPoints > 0) {
    await require("../loyalty/loyalty.service").apply(user._id, -user.loyaltyPoints, {
      reason: "expired",
      note: "Account deleted by the customer",
    });
  }

  const fresh = await User.findById(userId);
  fresh.set({
    name: "Deleted customer",
    phone: await placeholderPhone(),
    email: "",
    avatar: "",
    addresses: [],
    devices: [],
    liveLocation: undefined,
    referralCode: undefined,
    phoneVerifiedAt: undefined,
    status: "deleted",
    deletedAt: new Date(),
    notificationPrefs: { orders: false, offers: false, push: false, sms: false, whatsapp: false, email: false },
    meta: { deletion: { at: new Date(), reason: String(reason || "").slice(0, 300) } },
  });
  await fresh.save();

  // Everything else that was only about this person.
  const Cart = require("../cart/cart.model");
  const Wishlist = require("../wishlist/wishlist.model");
  const PushSubscription = require("../push/pushSubscription.model");
  const Otp = require("./otp.model");
  await Promise.all([
    Cart.deleteMany({ customer: fresh._id }),
    Wishlist.deleteMany({ customer: fresh._id }),
    PushSubscription.deleteMany({ user: fresh._id }),
    Otp.deleteMany({ phone: user.phone, role: "customer" }),
  ]);

  return { deletedAt: fresh.deletedAt };
}

module.exports = { check, deleteAccount };
