#!/usr/bin/env bash
# End-to-end smoke test for the P2P exchange API.
# Runs against a live API on http://localhost:3001 with the seeded users.
#
# By default the test wipes the transactional state of the DB so it is
# repeatable. Set NO_RESET=1 to skip that step (e.g. when running against a
# shared environment).

set -o pipefail

API="${API:-http://localhost:3001}"
PASSWORD="changeme"

if [[ -z "${NO_RESET:-}" ]]; then
  echo "Resetting test state via Prisma…"
  ( cd "$(dirname "$0")/.." && npx --no-install ts-node --transpile-only test/reset-test-state.ts >/dev/null )
fi

TMP=$(mktemp -d -t exchange-e2e.XXXXXX)
trap 'rm -rf "$TMP"' EXIT

# --- pretty printing -------------------------------------------------
RED=$'\033[31m'; GREEN=$'\033[32m'; YEL=$'\033[33m'; CYAN=$'\033[36m'; OFF=$'\033[0m'
pass=0; fail=0
section() { echo; echo "${CYAN}=== $1 ===${OFF}"; }
ok()      { echo "  ${GREEN}OK${OFF} $1"; pass=$((pass+1)); }
ko()      { echo "  ${RED}FAIL${OFF} $1"; fail=$((fail+1)); }
note()    { echo "  ${YEL}note${OFF} $1"; }

# --- HTTP helper ------------------------------------------------------
# Emits the HTTP status on the FIRST line and the body afterwards. Callers do:
#   raw=$(req JAR METHOD PATH [BODY])
#   st=$(echo "$raw" | head -n1)
#   resp=$(echo "$raw" | tail -n +2)
req() {
  local jar="$1" method="$2" path="$3" body="${4:-}"
  local out="$TMP/out.$$.$RANDOM"
  local rc
  if [[ -n "$body" ]]; then
    rc=$(curl -s -o "$out" -w "%{http_code}" -c "$jar" -b "$jar" \
      -H 'Content-Type: application/json' -X "$method" \
      -d "$body" "$API$path")
  else
    rc=$(curl -s -o "$out" -w "%{http_code}" -c "$jar" -b "$jar" \
      -X "$method" "$API$path")
  fi
  [[ -n "${DEBUG_E2E:-}" ]] && printf "DEBUG req %s %s -> %s\n" "$method" "$path" "$rc" >&2
  printf "%s\n" "$rc"
  cat "$out"
  rm -f "$out"
}

# Helpers for callers. The captured string is "STATUS\nBODY".
STATUS=""
BODY=""
# Run req and populate $STATUS and $BODY globally.
call() {
  local raw
  raw=$(req "$@")
  STATUS=$(printf "%s" "$raw" | head -n 1)
  BODY=$(printf "%s\n" "$raw" | tail -n +2)
}

expect_status() {
  local want="$1" got="$2" msg="$3"
  if [[ "$got" == "$want" ]]; then ok "$msg ($got)"; else ko "$msg (expected $want, got $got)"; fi
}

read_json() {
  local key="$1"
  python3 -c "
import json,sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
keys = '''$key'''.split('.')
for k in keys:
    if isinstance(d, list):
        try: d = d[int(k)]
        except: d = None; break
    elif isinstance(d, dict):
        d = d.get(k)
    else:
        d = None; break
    if d is None: break
print('' if d is None else d)
"
}

ensure_jar() {
  local label="$1" user="$2" jar="$3"
  rm -f "$jar"
  call "$jar" POST /auth/login "{\"email\":\"$user\",\"password\":\"$PASSWORD\"}"
  if [[ "$STATUS" != "200" ]]; then
    ko "login $label ($user) failed: status=$STATUS body=$BODY"
    return 1
  fi
  ok "login $label ($user)"
}

get_balance() {
  local jar="$1" symbol="$2" kind="$3"
  call "$jar" GET /wallet/balances
  printf "%s" "$BODY" | python3 -c "
import json,sys
arr=json.load(sys.stdin)
v=next((b['balance'] for b in arr if b['asset']=='$symbol' and b['kind']=='$kind'), '0')
print(v)
"
}

# --- Test plan -------------------------------------------------------
ADMIN_JAR="$TMP/admin.jar"
ALICE_JAR="$TMP/alice.jar"
BOB_JAR="$TMP/bob.jar"
NEW_USER_JAR="$TMP/new.jar"

# 1. Health / sanity
section "Health and reference data"
call "$TMP/anon.jar" GET /reference/fiat-currencies
if [[ "$STATUS" == "200" || "$STATUS" == "401" ]]; then ok "reference is reachable"; else ko "reference is not reachable: $STATUS"; fi

# 2. Auth: seeded login
section "Auth — seeded users"
ensure_jar admin admin@local "$ADMIN_JAR"
ensure_jar alice alice@local "$ALICE_JAR"
ensure_jar bob bob@local "$BOB_JAR"
call "$ALICE_JAR" GET /auth/me
expect_status 200 "$STATUS" "auth/me for alice"
ALICE_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$ALICE_ID" ]] && ok "alice id resolved $ALICE_ID" || ko "alice id missing"
call "$BOB_JAR" GET /auth/me
BOB_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$BOB_ID" ]] && ok "bob id resolved $BOB_ID" || ko "bob id missing"

# 3. Auth: fresh signup + duplicate
section "Auth — signup + logout"
RAND=${RANDOM}_$(date +%s)
new_email="probe${RAND}@local"
new_username="probe${RAND}"
call "$NEW_USER_JAR" POST /auth/signup \
  "{\"email\":\"$new_email\",\"username\":\"$new_username\",\"displayName\":\"Probe\",\"password\":\"longenoughpw1!\"}"
expect_status 201 "$STATUS" "signup new user"
call "$NEW_USER_JAR" POST /auth/logout
expect_status 200 "$STATUS" "logout new user"
call "$NEW_USER_JAR" POST /auth/signup \
  "{\"email\":\"$new_email\",\"username\":\"$new_username\",\"displayName\":\"Probe\",\"password\":\"longenoughpw1!\"}"
if [[ "$STATUS" == "409" || "$STATUS" == "400" ]]; then
  ok "duplicate signup rejected ($STATUS)"
else
  ko "duplicate signup allowed: $STATUS $BODY"
fi

# 4. Reference data
section "Reference data"
call "$ALICE_JAR" GET /reference/fiat-currencies
expect_status 200 "$STATUS" "list fiat currencies"
call "$ALICE_JAR" GET /reference/assets
expect_status 200 "$STATUS" "list assets"
TETH_ID=$(printf "%s" "$BODY" | python3 -c "
import json,sys
a=json.load(sys.stdin)
print(next((x['id'] for x in a if x['symbol']=='tETH'), ''))")
[[ -n "$TETH_ID" ]] && ok "tETH id: $TETH_ID" || ko "tETH asset missing"

# 5. Payment methods
section "Payment methods"
call "$ALICE_JAR" GET /payment-methods
expect_status 200 "$STATUS" "list payment methods"
PM_BANK_ID=$(printf "%s" "$BODY" | python3 -c "
import json,sys
a=json.load(sys.stdin)
print(next((x['id'] for x in a if x['code']=='BANK_TRANSFER'), ''))")
[[ -n "$PM_BANK_ID" ]] && ok "BANK_TRANSFER id: $PM_BANK_ID" || ko "BANK_TRANSFER missing"

# 6. Wallet — register from-address, simulate deposit
section "Wallet — deposits"
call "$ALICE_JAR" POST /wallet/deposits/register-from-address \
  '{"assetSymbol":"tETH","fromAddress":"0xa11ce00000000000000000000000000000000001"}'
expect_status 201 "$STATUS" "alice registers tETH from-address"
call "$BOB_JAR" POST /wallet/deposits/register-from-address \
  '{"assetSymbol":"tETH","fromAddress":"0xb0b0000000000000000000000000000000000001"}'
expect_status 201 "$STATUS" "bob registers tETH from-address"
A_AVAIL_BEFORE=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
note "alice tETH AVAILABLE before simulate = $A_AVAIL_BEFORE"
call "$ALICE_JAR" POST /wallet/deposits/simulate '{"assetSymbol":"tETH","amount":"5"}'
expect_status 201 "$STATUS" "simulate deposit 5 tETH for alice"
note "waiting 12s for mock-chain confirmations…"
sleep 12
A_AVAIL=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
note "alice tETH AVAILABLE after = $A_AVAIL"
python3 -c "import sys; sys.exit(0 if (float('$A_AVAIL')-float('$A_AVAIL_BEFORE')) >= 5 - 1e-9 else 1)" \
  && ok "alice balance grew by >=5 tETH" || ko "alice balance delta only $(python3 -c "print(float('$A_AVAIL')-float('$A_AVAIL_BEFORE'))")"

# 7. Ad lifecycle
section "Ads — create / list / detail / close"
adbody=$(cat <<JSON
{
  "kind": "SELL",
  "assetSymbol": "tETH",
  "fiatCurrency": "USD",
  "pricePerUnit": "100.00",
  "totalAmount": "2",
  "minOrderFiat": "10",
  "maxOrderFiat": "180",
  "paymentMethods": [{
    "paymentMethodId": "$PM_BANK_ID",
    "fields": {"bankName":"DemoBank","accountHolder":"Alice","accountNumber":"123456","ifscOrSwift":"DEMO0001"}
  }]
}
JSON
)
A_ESC_BEFORE=$(get_balance "$ALICE_JAR" tETH ESCROW)
A_AVAIL_BEFORE_AD=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
call "$ALICE_JAR" POST /ads "$adbody"
expect_status 201 "$STATUS" "create SELL ad"
AD_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$AD_ID" ]] && ok "ad id $AD_ID" || ko "ad id missing"
A_AVAIL2=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
A_ESC=$(get_balance "$ALICE_JAR" tETH ESCROW)
note "after ad: AVAILABLE=$A_AVAIL2 ESCROW=$A_ESC (was AVAIL=$A_AVAIL_BEFORE_AD ESCROW=$A_ESC_BEFORE)"
python3 -c "import sys; sys.exit(0 if abs(float('$A_AVAIL_BEFORE_AD') - float('$A_AVAIL2') - 2.0) < 1e-9 else 1)" \
  && ok "alice AVAILABLE decreased by 2 tETH" || ko "alice AVAILABLE delta unexpected"
python3 -c "import sys; sys.exit(0 if abs(float('$A_ESC') - float('$A_ESC_BEFORE') - 2.0) < 1e-9 else 1)" \
  && ok "alice ESCROW increased by 2 tETH" || ko "alice ESCROW delta unexpected ($A_ESC vs $A_ESC_BEFORE)"

# Marketplace (now login-required)
call "$BOB_JAR" GET "/ads/marketplace?kind=SELL"
expect_status 200 "$STATUS" "marketplace listing as logged-in"
M_AD=$(printf "%s" "$BODY" | python3 -c "
import json,sys
arr=json.load(sys.stdin)
print(next((a['id'] for a in arr if a['id']=='$AD_ID'), ''))")
[[ "$M_AD" == "$AD_ID" ]] && ok "our ad visible on marketplace" || ko "ad not visible on marketplace"

# Marketplace must reject anonymous
status=$(curl -s -o /dev/null -w "%{http_code}" "$API/ads/marketplace")
[[ "$status" == "401" ]] && ok "marketplace rejects anonymous (401)" || ko "marketplace accessible anonymous: $status"

# Ad detail
call "$BOB_JAR" GET "/ads/$AD_ID"
expect_status 200 "$STATUS" "fetch ad detail"

# 8. Order happy path
section "Orders — happy path"
orderbody="{ \"adId\": \"$AD_ID\", \"fiatAmount\": \"50\", \"paymentMethodId\": \"$PM_BANK_ID\" }"
B_AVAIL_BEFORE=$(get_balance "$BOB_JAR" tETH AVAILABLE)
call "$BOB_JAR" POST /orders "$orderbody"
expect_status 201 "$STATUS" "bob places order"
ORDER_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$ORDER_ID" ]] && ok "order id $ORDER_ID" || ko "order id missing"

# self-order should fail
call "$ALICE_JAR" POST /orders "$orderbody"
[[ "$STATUS" == "400" ]] && ok "self-order rejected ($STATUS)" || ko "self-order allowed: $STATUS $BODY"

# Accept order as seller
call "$ALICE_JAR" POST "/orders/$ORDER_ID/accept"
expect_status 201 "$STATUS" "alice accepts order"

# Mark paid as buyer
call "$BOB_JAR" POST "/orders/$ORDER_ID/mark-paid" "{}"
expect_status 201 "$STATUS" "bob marks order paid"

# Release as seller
call "$ALICE_JAR" POST "/orders/$ORDER_ID/release"
expect_status 201 "$STATUS" "alice releases crypto"

# Bob should now have +0.5 tETH (50 USD @ 100 USD/tETH) versus his prior balance
B_AVAIL=$(get_balance "$BOB_JAR" tETH AVAILABLE)
delta=$(python3 -c "print(round(float('$B_AVAIL')-float('$B_AVAIL_BEFORE'), 8))")
note "bob tETH AVAILABLE delta = $delta"
python3 -c "import sys; sys.exit(0 if abs($delta - 0.5) < 1e-9 else 1)" \
  && ok "bob received 0.5 tETH" || ko "bob delta $delta (expected 0.5)"
A_ESC2=$(get_balance "$ALICE_JAR" tETH ESCROW)
python3 -c "import sys; sys.exit(0 if abs(float('$A_ESC2') - float('$A_ESC_BEFORE') - 1.5) < 1e-9 else 1)" \
  && ok "alice ESCROW net +1.5 tETH" || ko "alice ESCROW = $A_ESC2 (expected $A_ESC_BEFORE + 1.5)"

# 9. Order cancel
section "Orders — cancel restores escrow"
orderbody2="{ \"adId\": \"$AD_ID\", \"fiatAmount\": \"20\", \"paymentMethodId\": \"$PM_BANK_ID\" }"
call "$BOB_JAR" POST /orders "$orderbody2"
expect_status 201 "$STATUS" "bob places second order (will cancel)"
ORDER2=$(printf "%s" "$BODY" | read_json id)
call "$BOB_JAR" POST "/orders/$ORDER2/cancel"
expect_status 201 "$STATUS" "bob cancels second order"
call "$BOB_JAR" GET "/ads/$AD_ID"
avail=$(printf "%s" "$BODY" | read_json availableAmount)
note "ad availableAmount = $avail"
python3 -c "import sys; sys.exit(0 if abs(float('$avail') - 1.5) < 1e-9 else 1)" \
  && ok "ad availableAmount = 1.5" || ko "ad availableAmount = $avail (expected 1.5)"

# 10. Dispute
section "Disputes — admin force-release"
call "$BOB_JAR" POST /orders "{\"adId\":\"$AD_ID\",\"fiatAmount\":\"30\",\"paymentMethodId\":\"$PM_BANK_ID\"}"
expect_status 201 "$STATUS" "bob places order to dispute"
ORDER3=$(printf "%s" "$BODY" | read_json id)
call "$ALICE_JAR" POST "/orders/$ORDER3/accept" "{}" >/dev/null
call "$BOB_JAR" POST "/orders/$ORDER3/mark-paid" "{}" >/dev/null
call "$BOB_JAR" POST "/orders/$ORDER3/dispute" '{"reason":"seller unresponsive"}'
expect_status 201 "$STATUS" "bob opens dispute"
call "$ADMIN_JAR" GET "/admin/disputes?resolution=UNRESOLVED"
expect_status 200 "$STATUS" "admin lists disputes"
DISPUTE_ID=$(printf "%s" "$BODY" | python3 -c "
import json,sys
arr=json.load(sys.stdin)
print(next((d['id'] for d in arr if d['orderId']=='$ORDER3'), ''))")
[[ -n "$DISPUTE_ID" ]] && ok "dispute located $DISPUTE_ID" || ko "dispute not found"
B_AVAIL_BEFORE_DISP=$(get_balance "$BOB_JAR" tETH AVAILABLE)
call "$ADMIN_JAR" POST "/admin/disputes/$DISPUTE_ID/resolve" '{"resolution":"RELEASED_TO_BUYER"}'
expect_status 201 "$STATUS" "admin resolves dispute → release"
B_AVAIL2=$(get_balance "$BOB_JAR" tETH AVAILABLE)
delta=$(python3 -c "print(round(float('$B_AVAIL2')-float('$B_AVAIL_BEFORE_DISP'), 8))")
python3 -c "import sys; sys.exit(0 if abs($delta - 0.3) < 1e-9 else 1)" \
  && ok "bob received +0.3 tETH from dispute resolution" || ko "bob delta $delta (expected 0.3)"

# 11. Withdrawal flow with TOTP
section "Withdrawals — TOTP + admin approval"
call "$BOB_JAR" POST /auth/totp/enroll "{}"
expect_status 201 "$STATUS" "bob TOTP enroll"
B_TOTP_SECRET=$(printf "%s" "$BODY" | read_json secret)
if [[ -n "$B_TOTP_SECRET" ]]; then
  ok "bob TOTP secret returned"
  CODE=$(python3 -c "
import hmac,hashlib,base64,struct,time
secret='$B_TOTP_SECRET'
key=base64.b32decode(secret.replace(' ','').upper())
t=int(time.time()//30)
msg=struct.pack('>Q', t)
h=hmac.new(key, msg, hashlib.sha1).digest()
o=h[-1]&0x0f
code=(struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000
print(f'{code:06d}')")
  note "computed TOTP for verify: $CODE"
  call "$BOB_JAR" POST /auth/totp/verify "{\"code\":\"$CODE\"}"
  expect_status 200 "$STATUS" "bob TOTP verify"
else
  ko "no totp secret in enroll response"
fi
W_CODE=$(python3 -c "
import hmac,hashlib,base64,struct,time
secret='$B_TOTP_SECRET'
key=base64.b32decode(secret.replace(' ','').upper())
t=int(time.time()//30)
msg=struct.pack('>Q', t)
h=hmac.new(key, msg, hashlib.sha1).digest()
o=h[-1]&0x0f
code=(struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000
print(f'{code:06d}')")
call "$BOB_JAR" POST /wallet/withdrawals \
  "{\"assetSymbol\":\"tETH\",\"toAddress\":\"0xdeadbeef000000000000000000000000deadbeef\",\"amount\":\"0.1\",\"totpCode\":\"$W_CODE\"}"
expect_status 201 "$STATUS" "bob requests withdrawal"
WITHDRAW_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$WITHDRAW_ID" ]] && ok "withdrawal id $WITHDRAW_ID" || ko "no withdrawal id"
call "$ADMIN_JAR" POST "/admin/withdrawals/$WITHDRAW_ID/review" '{"decision":"APPROVE"}'
expect_status 201 "$STATUS" "admin approves withdrawal"
sleep 12
call "$BOB_JAR" GET /wallet/withdrawals
W_STATUS=$(printf "%s" "$BODY" | python3 -c "
import json,sys
arr=json.load(sys.stdin)
print(next((w['status'] for w in arr if w['id']=='$WITHDRAW_ID'), 'NOTFOUND'))")
note "withdrawal status = $W_STATUS"
[[ "$W_STATUS" == "CONFIRMED" || "$W_STATUS" == "BROADCAST" || "$W_STATUS" == "APPROVED" ]] \
  && ok "withdrawal progressed: $W_STATUS" || ko "withdrawal stuck: $W_STATUS"

# 12. Chat
section "Chat — order room"
call "$ALICE_JAR" POST "/chat/order/$ORDER_ID/ensure" "{}"
expect_status 201 "$STATUS" "alice ensures order chat room"
ROOM_ID=$(printf "%s" "$BODY" | read_json id)
[[ -n "$ROOM_ID" ]] && ok "room id $ROOM_ID" || ko "no room id"
call "$ALICE_JAR" POST "/chat/$ROOM_ID/messages" '{"body":"hello bob"}'
expect_status 201 "$STATUS" "alice posts chat message"
call "$BOB_JAR" POST "/chat/$ROOM_ID/messages" '{"body":"hi alice"}'
expect_status 201 "$STATUS" "bob posts chat message"
call "$ALICE_JAR" GET "/chat/$ROOM_ID/messages"
expect_status 200 "$STATUS" "list chat messages"
COUNT=$(printf "%s" "$BODY" | python3 -c "import json,sys; print(len(json.load(sys.stdin)))")
[[ "$COUNT" -ge 2 ]] && ok "chat history has $COUNT messages" || ko "chat history only $COUNT messages"

# 13. Close ad refund
section "Close ad refunds remaining escrow"
A_AVAIL_PRE=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
A_ESC_PRE=$(get_balance "$ALICE_JAR" tETH ESCROW)
call "$ALICE_JAR" POST "/ads/$AD_ID/close"
expect_status 201 "$STATUS" "close ad"
A_ESC_POST=$(get_balance "$ALICE_JAR" tETH ESCROW)
A_AVAIL_POST=$(get_balance "$ALICE_JAR" tETH AVAILABLE)
note "post-close: AVAILABLE=$A_AVAIL_POST ESCROW=$A_ESC_POST (was AV=$A_AVAIL_PRE ESC=$A_ESC_PRE)"
python3 -c "import sys; sys.exit(0 if abs(float('$A_ESC_POST') - float('$A_ESC_PRE') + float('$A_ESC_PRE')) < 1e-9 else 1)" \
  && ok "alice ESCROW drained on close" || ko "alice ESCROW after close = $A_ESC_POST"

# 14. Admin endpoints
section "Admin — listings"
call "$ADMIN_JAR" GET /admin/users
expect_status 200 "$STATUS" "admin lists users"
call "$ADMIN_JAR" GET /admin/ledger/transactions
expect_status 200 "$STATUS" "admin reads ledger transactions"
call "$ADMIN_JAR" GET /admin/ledger/wallet-activity
expect_status 200 "$STATUS" "admin reads wallet activity"
call "$BOB_JAR" GET /admin/users
[[ "$STATUS" == "403" ]] && ok "non-admin gets 403 on /admin/users" || ko "non-admin got $STATUS on /admin/users"

# 15. Refresh tokens
section "Auth — refresh tokens"
call "$ALICE_JAR" POST /auth/refresh
expect_status 200 "$STATUS" "alice refresh access token"
call "$ALICE_JAR" GET /auth/me
expect_status 200 "$STATUS" "alice/me after refresh"

# 16. KYC visibility for seeded
section "KYC — seeded user"
call "$BOB_JAR" GET /kyc/me
expect_status 200 "$STATUS" "kyc/me"
status_now=$(printf "%s" "$BODY" | read_json status)
note "bob kyc status: $status_now"

# 17. KYC flow for a brand new user
section "KYC — fresh user flow"
NEW_KYC_JAR="$TMP/newkyc.jar"
KYC_RAND=${RANDOM}_$(date +%s)
KYC_EMAIL="kyc${KYC_RAND}@local"
KYC_USER="kyc${KYC_RAND}"
call "$NEW_KYC_JAR" POST /auth/signup \
  "{\"email\":\"$KYC_EMAIL\",\"username\":\"$KYC_USER\",\"displayName\":\"KYC Test\",\"password\":\"longenoughpw1!\"}"
expect_status 201 "$STATUS" "new user signup for KYC test"
call "$NEW_KYC_JAR" GET /kyc/me
expect_status 200 "$STATUS" "fresh /kyc/me"
status_now=$(printf "%s" "$BODY" | read_json status)
[[ "$status_now" == "NONE" || -z "$status_now" ]] && ok "fresh user kyc=NONE/empty" || ko "fresh user kyc=$status_now"
call "$NEW_KYC_JAR" POST /kyc/start '{"fullName":"KYC Person","country":"DE","documentRef":"doc-123"}'
expect_status 201 "$STATUS" "kyc/start submission"
note "waiting 6s for mock KYC auto-approval..."
sleep 6
call "$NEW_KYC_JAR" GET /kyc/me
status_after_wait=$(printf "%s" "$BODY" | read_json status)
[[ "$status_after_wait" == "APPROVED" ]] && ok "KYC auto-approved" || ko "KYC ended as $status_after_wait"

# 18. KYC gate on ad creation
section "Ads — KYC gate"
NO_KYC_JAR="$TMP/nokyc.jar"
NK_RAND=${RANDOM}_$(date +%s)
NK_EMAIL="nokyc${NK_RAND}@local"
NK_USER="nokyc${NK_RAND}"
call "$NO_KYC_JAR" POST /auth/signup \
  "{\"email\":\"$NK_EMAIL\",\"username\":\"$NK_USER\",\"displayName\":\"No KYC\",\"password\":\"longenoughpw1!\"}"
expect_status 201 "$STATUS" "no-kyc user signup"
adbody_nokyc=$(cat <<JSON
{
  "kind":"SELL","assetSymbol":"tETH","fiatCurrency":"USD",
  "pricePerUnit":"100","totalAmount":"1","minOrderFiat":"10","maxOrderFiat":"50",
  "paymentMethods":[{"paymentMethodId":"$PM_BANK_ID","fields":{"bankName":"X","accountHolder":"Y","accountNumber":"0000","ifscOrSwift":"DEMO"}}]
}
JSON
)
call "$NO_KYC_JAR" POST /ads "$adbody_nokyc"
[[ "$STATUS" == "403" || "$STATUS" == "400" ]] && ok "ad creation blocked without KYC ($STATUS)" || ko "ad created without KYC: $STATUS $BODY"

# 19. BUY ad flow
section "Ads — BUY ad creation"
buy_adbody=$(cat <<JSON
{
  "kind":"BUY","assetSymbol":"tETH","fiatCurrency":"USD",
  "pricePerUnit":"105","totalAmount":"1","minOrderFiat":"10","maxOrderFiat":"100",
  "paymentMethods":[{"paymentMethodId":"$PM_BANK_ID","fields":{"bankName":"BuyBank","accountHolder":"Bob","accountNumber":"7777","ifscOrSwift":"DEMO"}}]
}
JSON
)
B_ESC_BEFORE_BUY=$(get_balance "$BOB_JAR" tETH ESCROW)
call "$BOB_JAR" POST /ads "$buy_adbody"
expect_status 201 "$STATUS" "create BUY ad"
BUY_AD_ID=$(printf "%s" "$BODY" | read_json id)
B_ESC_AFTER_BUY=$(get_balance "$BOB_JAR" tETH ESCROW)
[[ "$B_ESC_BEFORE_BUY" == "$B_ESC_AFTER_BUY" ]] && ok "BUY ad creation does not lock seller escrow" \
  || ko "BUY ad shifted escrow ($B_ESC_BEFORE_BUY -> $B_ESC_AFTER_BUY)"
call "$BOB_JAR" POST "/ads/$BUY_AD_ID/close"
expect_status 201 "$STATUS" "close BUY ad"

# 20. Validation errors
section "Validation"
call "$BOB_JAR" POST /orders '{"fiatAmount":"10"}'
[[ "$STATUS" == "400" ]] && ok "missing adId rejected (400)" || ko "missing adId not 400: $STATUS"
bad_ad='{"kind":"SELL","assetSymbol":"tETH","fiatCurrency":"USD","pricePerUnit":"100","totalAmount":"1","minOrderFiat":"10","maxOrderFiat":"50","paymentMethods":[]}'
call "$ALICE_JAR" POST /ads "$bad_ad"
[[ "$STATUS" == "400" ]] && ok "ad with empty paymentMethods rejected" || ko "empty paymentMethods accepted: $STATUS"
nojar="$TMP/empty.jar"; rm -f "$nojar"
call "$nojar" GET /auth/me
[[ "$STATUS" == "401" ]] && ok "no auth -> 401" || ko "no auth got $STATUS"

# 21. Password reset
section "Auth — password reset"
PR_JAR="$TMP/pr.jar"
PR_RAND=${RANDOM}_$(date +%s)
PR_EMAIL="pr${PR_RAND}@local"
PR_USER="pr${PR_RAND}"
call "$PR_JAR" POST /auth/signup \
  "{\"email\":\"$PR_EMAIL\",\"username\":\"$PR_USER\",\"displayName\":\"PR\",\"password\":\"originalpw1!\"}"
expect_status 201 "$STATUS" "PR user signup"
call "$PR_JAR" POST /auth/forgot-password "{\"email\":\"$PR_EMAIL\"}"
expect_status 200 "$STATUS" "forgot-password issued"

# 22. Wallet activity / history endpoints
section "Wallet — activity & history"
call "$BOB_JAR" GET /wallet/activity
expect_status 200 "$STATUS" "bob /wallet/activity"
call "$BOB_JAR" GET /wallet/deposits
expect_status 200 "$STATUS" "bob /wallet/deposits"
call "$BOB_JAR" GET /wallet/withdrawals
expect_status 200 "$STATUS" "bob /wallet/withdrawals"

# 23. Marketplace filtering
section "Marketplace — filters"
call "$BOB_JAR" GET "/ads/marketplace?kind=BUY&assetSymbol=tETH&fiatCurrency=USD"
expect_status 200 "$STATUS" "marketplace filter (BUY/tETH/USD)"
call "$BOB_JAR" GET "/ads/marketplace?kind=SELL&assetSymbol=tUSDC"
expect_status 200 "$STATUS" "marketplace filter (SELL/tUSDC) returns empty list ok"

# 24. Login with wrong password
section "Auth — bad password"
call "$TMP/badpw.jar" POST /auth/login '{"email":"alice@local","password":"wrong-password"}'
[[ "$STATUS" == "401" || "$STATUS" == "400" ]] && ok "bad password rejected ($STATUS)" || ko "bad password got $STATUS"

# --- Done ------------------------------------------------------------
echo
echo "${CYAN}--- summary ---${OFF}"
echo "  pass: ${GREEN}$pass${OFF}"
echo "  fail: ${RED}$fail${OFF}"
[[ "$fail" -eq 0 ]] && exit 0 || exit 1
