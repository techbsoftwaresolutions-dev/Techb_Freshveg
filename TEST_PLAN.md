# Hosur Basket — test plan and open gaps (4 December 2026)

Covers the website, customer app, delivery app, admin and API. Built from the current code,
`BUG_AUDIT.md` (27 Oct) and `PROJECT_CONTEXT.md` (14 Nov), each claim re-checked against today's code.

**Automated coverage today: none** except `npm run smoke` in `backend/`. Every case below is manual
unless noted.

Priority: **P0** = must pass before launch · **P1** = first week · **P2** = later.

---

## Part A — Open problems found in the code (fix or accept before launch)

| # | Problem | Where | Risk | Status |
|---|---|---|---|---|
| G1 | A rider can mark **any** order DELIVERED through `POST /orders/:id/status`, without being assigned and **without the customer's OTP** (the OTP check only lives in `completeDelivery`) | `order.routes.js` `/:id/status`, `order.service.js` | Fake deliveries, COD marked collected | **Fixed 2026-12-04** (B02) |
| G2 | Rider queue returns the full order, **including the customer's delivery OTP** | `order.routes.js` `/delivery/queue` (`order.toJSON()`) | OTP proof is meaningless | **Fixed 2026-12-04** (B04; also GET /:id, /track, history) |
| G3 | Rider queue/history accept `?partner=<id>` from a rider: one rider can read another's orders and customer addresses | `order.routes.js` `/delivery/queue`, `/delivery/history` | Privacy leak | **Fixed 2026-12-04** (also GET /orders list) |
| G4 | Two customers buying the last unit at the same moment can **both succeed** (read-then-save stock reservation) | `inventory.service.js` `reserve()` | Overselling | **Open** (B05) |
| G5 | A checkout that fails after stock is reserved can leave a half-made order and locked stock | `order.service.js` place order | Stuck stock, confused customers | **Open** (B06) |
| G6 | Picked quantity doesn't re-price the order or release unused stock; negative quantities accepted | `order.routes.js` `/:id/pick` | Wrong bills, stock drift | **Open** (B07) |
| G7 | A second "refund to source" after a partial refund is marked completed **without money moving** | `payment.service.js` `refund()` (`status: "captured"` only) | Customer not refunded | **Open** (B08) |
| G8 | Retrying payment with the same idempotency key returns the wrong shape; key not scoped to the customer | `payment.service.js` `initiate()` | Retry breaks checkout | **Open** (B09) |
| G9 | Checkout values loyalty points at a fixed 10 paise, ignoring the admin setting | `pricing.service.js` (`* 10`) | Wrong discounts if setting changed | **Open** (B10) |
| G10 | Customers could confirm unpaid UPI/COD payments themselves | `payment.service.js` `confirm()` | Free orders | **Fixed today** (B01) |
| G11 | Razorpay webhook signature never matched (body re-serialised) and `RAZORPAY_WEBHOOK_SECRET` is empty | `app.js`, `payment.routes.js`, env | Paid orders stuck "awaiting payment" | **Code fixed today**; secret + dashboard webhook still to set |
| G12 | Live server uses an old **test** Razorpay key; site not yet registered with Razorpay | hPanel env, Razorpay dashboard | No online payments | **Config — to do** |
| G13 | `JWT_SECRET` / `JWT_REFRESH_SECRET` are the default `change-me…` values | hPanel env | Anyone can forge a login, including admin | **Config — to do** |
| G14 | No SMS provider set; `OTP_SHOW_CODE=true` shows the sign-in code on screen, and codes are printed in server logs | hPanel env, `auth.routes.js` | Anyone can sign in as any customer | **Config — decide** |
| G15 | `WHATSAPP_DRY_RUN=true` in production; SMS/push/email notification channels are not implemented | hPanel env, `notifications/channels.js` | Customers/owner get no outside messages | **Open** |
| G16 | Customer **app** has no online payment (UPI via Razorpay), no wallet top-up and no return request — website has all three | `customer-app/src/screens` | App users can only pay COD/manual UPI, can't return | **Open** |
| G17 | Cash a rider collects for an unpaid UPI order isn't recorded; staff must mark it received | delivery flow | Cash reconciliation gaps | **Open** |
| G18 | Hostinger stops the app after 5 idle minutes; hourly/daily jobs (win-back, cart/loyalty expiry, notification purge) may never run on quiet days | hosting + `jobs/scheduler.js` | Housekeeping silently skipped | **Open** |
| G19 | Hostinger firewall blocked our IP during a 40-user test; heavy legitimate users behind one IP could be blocked too | hPanel Security | Lost customers | **Check settings** |
| G20 | Secrets committed to git (`backend/.env`, `deploy/hosurbasket-app.env`) | repo | Key leak | **Rotate + remove** |

---

## Part B — Test cases

### 1. Sign-in and accounts (website, customer app, delivery app, admin)

| ID | Test | Expected | P |
|---|---|---|---|
| AU-01 | New customer enters phone → gets code → enters it | Account created, signed in | P0 |
| AU-02 | Wrong code 5 times | Blocked with a clear message; correct code later works after the wait | P0 |
| AU-03 | Expired code (after expiry time) | Rejected, can request a new one | P0 |
| AU-04 | Request code twice quickly | Second request limited (cooldown message) | P1 |
| AU-05 | Code is **not** shown on screen and **not** in server logs in production | Code only arrives by SMS | P0 (G14) |
| AU-06 | Blocked customer tries to sign in | Refused | P1 |
| AU-07 | Rider signs in to delivery app with phone/OTP | Lands on My runs | P0 |
| AU-08 | Customer number used on delivery app / admin | Refused | P0 |
| AU-09 | Staff signs in to admin with phone + password; wrong password | Correct → dashboard; wrong → error, no lockout of others | P0 |
| AU-10 | Staff without a permission opens that admin page / calls its API | Page hidden or 403 | P0 |
| AU-11 | Token edited by hand / signed with another secret | 401, sent to sign-in | P0 (G13) |
| AU-12 | Sign out, press back | Protected pages not shown | P1 |
| AU-13 | Edit profile name/email; add, edit, delete address | Saved; checkout shows updated addresses | P1 |

### 2. Browse, search, product page

| ID | Test | Expected | P |
|---|---|---|---|
| BR-01 | Home loads banners, categories, deals, offers | All sections show, no broken images | P0 |
| BR-02 | Pincode / location set to a served area, then an unserved one | Served: prices + stock; unserved: clear "we don't deliver here" | P0 |
| BR-03 | Category listing: filters (brand, price, in stock, offers) and sorts | Results and counts match filters; paging has no repeats | P1 |
| BR-04 | Search "onion", "toma" (partial), "zzzz" | Matches; partial words match; empty state for no results | P0 |
| BR-05 | Product page: pick pack size, price/MRP/discount update | Correct price per pack | P0 |
| BR-06 | Out-of-stock product | "Out of stock", cannot add; "Notify me" registers | P1 |
| BR-07 | Notify-me then restock in admin | Customer notified once | P2 |
| BR-08 | Wishlist add/remove (web + app) | Persists across sign-out/in | P1 |
| BR-09 | Reviews show; customer reviews a delivered product | Review goes to moderation; appears after approval | P2 |

### 3. Cart and pricing

| ID | Test | Expected | P |
|---|---|---|---|
| CA-01 | Add, change quantity, remove items | Totals update correctly | P0 |
| CA-02 | Guest cart, then sign in | Guest cart merges into account cart | P1 |
| CA-03 | Quantity above stock | Capped with a message | P0 |
| CA-04 | Below minimum order / free-delivery threshold | Correct delivery fee; minimum enforced | P0 |
| CA-05 | Valid coupon, expired coupon, coupon over its use limit, coupon on wrong category | Applied / clear rejection reason | P0 |
| CA-06 | Use wallet balance and loyalty points at checkout | Discount = setting value; balance/points debited once | P1 (G9) |
| CA-07 | Price changed in admin while item in cart | Cart shows new price before payment | P1 |

### 4. Checkout and payment

| ID | Test | Expected | P |
|---|---|---|---|
| PA-01 | **COD order** | Order confirmed immediately; admin shows "Cash on delivery" | P0 |
| PA-02 | COD above the store's COD limit | COD disabled with reason | P1 |
| PA-03 | **UPI via Razorpay** (website), pay successfully | Razorpay opens; order becomes confirmed; admin shows "Paid · Online" | P0 (G12) |
| PA-04 | Razorpay: close the window without paying | Order stays "awaiting payment"; "Pay now" retries | P0 |
| PA-05 | Razorpay: payment fails (use a failing test method) | Clear error; order unpaid; retry works | P0 |
| PA-06 | Pay, then close the tab before returning to the site | **Webhook** confirms the order within a minute | P0 (G11) |
| PA-07 | Webhook with a wrong signature | 400; nothing changes | P0 |
| PA-08 | Call `/payments/:id/confirm` on an unpaid UPI/COD payment | Refused ("confirmed by the store") | P0 (G10) |
| PA-09 | Manual UPI: QR shows the right amount and VPA | Correct; order awaits staff confirmation | P1 |
| PA-10 | Staff marks manual UPI payment received | Order moves on; label "Paid" | P1 |
| PA-11 | Double-click "Place order" / "Pay" | Exactly one order and one payment | P0 (G8) |
| PA-12 | Two customers buy the last unit together | Only one succeeds | P0 (G4) |
| PA-13 | Wallet top-up ₹10 / ₹10,000 / ₹10,001 / ₹10.50 | First two work; others refused | P1 |
| PA-14 | Same on the customer **app** | Currently no online payment in app | P0 decision (G16) |

### 5. Order lifecycle — store side (admin)

| ID | Test | Expected | P |
|---|---|---|---|
| OR-01 | New order appears in admin with sound/notification; owner WhatsApp alert | Shows within seconds; alert sent (not dry-run) | P0 (G15) |
| OR-02 | Accept → picking → packing → ready | Each step only offers allowed next actions; customer sees status | P0 |
| OR-03 | Pick fewer than ordered / mark item unavailable | Bill reduced and stock released accordingly | P0 (G6) |
| OR-04 | Pick a negative quantity | Refused | P0 (G6) |
| OR-05 | Assign rider; unassign; reassign | Rider gets/loses the job | P0 |
| OR-06 | Reject an order; cancel a paid order | Customer told why; paid → refund created | P0 |
| OR-07 | Print/download invoice twice | Same invoice number both times | P1 |
| OR-08 | Orders list labels: Paid · Online / Paid · Cash / Cash on delivery / Not paid / Refunded | Match each order's real state | P0 |

### 6. Delivery (rider app)

| ID | Test | Expected | P |
|---|---|---|---|
| DL-01 | Rider sees only **their** assigned orders | Yes | P0 |
| DL-02 | Rider calls queue/history with `?partner=<other rider>` | Must still see only their own | P0 (G3) |
| DL-03 | Rider's queue response does **not** contain the customer OTP | No `otp` in response | P0 (G2) |
| DL-04 | Picked up → out for delivery → arrived → enter customer OTP | Delivered; wrong OTP refused | P0 |
| DL-05 | Rider marks an order delivered via `POST /orders/:id/status` with no OTP, or for an order assigned to someone else | Refused | P0 (G1) |
| DL-06 | COD order card | "Cash on delivery · Collect ₹X" | P0 |
| DL-07 | Prepaid order card | "Paid online", nothing to collect | P0 |
| DL-08 | UPI order not paid | "Not paid · Collect ₹X" with warning | P0 |
| DL-09 | Proof photo upload; live location sharing | Photo saved on order; location updates | P1 |
| DL-10 | History & earnings for today / week | Counts and cash total correct | P1 |
| DL-11 | Admin: COD outstanding per rider → settle | Settled amount clears from outstanding | P1 |

### 7. Cancellations, returns, refunds

| ID | Test | Expected | P |
|---|---|---|---|
| RF-01 | Customer cancels before packing | Cancelled; stock released; paid → refund | P0 |
| RF-02 | Customer tries to cancel after dispatch | Not allowed (or business rule decided) | P1 |
| RF-03 | Return request on website within 24 h of delivery | Created; visible in admin Returns | P1 |
| RF-04 | Same on customer app | No return screen in app today | P1 (G16) |
| RF-05 | Approve → collected → refund to wallet | Wallet credited once | P1 |
| RF-06 | Refund to source (Razorpay), then a second partial refund | Both actually reach Razorpay | P0 (G7) |
| RF-07 | Decline a return | Order back to delivered; **no** second stock dispatch or loyalty points | P1 |

### 8. Wallet, loyalty, referrals, notifications, support

| ID | Test | Expected | P |
|---|---|---|---|
| WL-01 | Loyalty points earned on delivery; expire on schedule | Correct amounts; expiry runs | P2 (G18) |
| WL-02 | Referral code: friend signs up and orders | Reward credited per rules, once | P2 |
| NT-01 | Each order status sends the in-app notification | Received in app/web | P1 |
| NT-02 | WhatsApp/SMS order updates | Actually delivered | P1 (G15) |
| SP-01 | Customer opens a support ticket in app; staff replies | Both see the thread | P2 |

### 9. Admin back office

| ID | Test | Expected | P |
|---|---|---|---|
| AD-01 | Create product with variants, image, category attributes; publish | Visible on site within ~30 s | P0 |
| AD-02 | Edit price / hide product | Site updates; hidden product not reachable | P0 |
| AD-03 | Receive stock, adjust stock, low-stock list | Numbers match movements log | P0 |
| AD-04 | POS bill at counter | Stock reduced; bill number series correct | P1 |
| AD-05 | Offers / coupons / banners create, schedule, pause | Appear and disappear on time | P1 |
| AD-06 | Delivery zones, slots, pincodes | Checkout respects them | P0 |
| AD-07 | Customers: Active now count, Activity filter, Last active | Match real use within 5 min | P2 |
| AD-08 | Reports totals vs orders list | Match | P1 |
| AD-09 | Audit log records staff actions (refund, settle, price edit) | Entries present | P2 |

### 10. Non-functional

| ID | Test | Expected | P |
|---|---|---|---|
| NF-01 | 40 users browsing at once (CDN cached) | ~0.3 s median, no errors (passed 4 Dec) | P1 |
| NF-02 | 20 users searching/checking out at once, from an allow-listed IP | No errors; p95 under 2 s | P1 (G19) |
| NF-03 | First request after 5+ idle minutes | Page loads without error (cold start) | P1 (G18) |
| NF-04 | Phone 360 px wide, slow 3G | Usable checkout; no horizontal scroll | P1 |
| NF-05 | `robots.txt`, `llms.txt`, sitemap, MCP card return 200 on live | Yes | P2 |
| NF-06 | Nightly DB backup exists and restore works once | Restored copy opens | P1 |
| NF-07 | Error pages: wrong URL, API down | Friendly 404 / "store unreachable" | P2 |

---

## Suggested launch order

1. **Config, no code (today):** G12 live Razorpay keys, G13 JWT secrets, G14 SMS or a decision on
   `OTP_SHOW_CODE`, G15 `WHATSAPP_DRY_RUN=false`, G11 webhook secret, G20 rotate secrets.
2. **Security code fixes:** G1, G2, G3 (small, contained changes in `order.routes.js`).
3. Run every **P0** case above on the live site.
4. Then G4–G9 (stock, checkout and refund correctness), G16 (app payment/returns).
