#!/usr/bin/env bash
# Shared secrets for the local stack, generated once and never committed:
#   SPAREKEY_BRAIN_TOKEN  the same in both .env files (brain <-> SpareKey API, server to server)
#   PUSH_PUBLIC_KEY / PUSH_PRIVATE_KEY  Web Push (VAPID) keys so the guest app can ring with the app closed
#   SPAREKEY_SETUP_TOKEN  one-time code that creates the office account at /sparekey-staff.html
set -euo pipefail
api=backend/sparekey-api/.env
brain=backend/case-brain/.env
get() { grep -E "^$1=.+" "$2" 2>/dev/null | head -1 | cut -d= -f2- || true; }
put() {  # put KEY VALUE FILE: replace or append; the value goes through the environment, never argv, taken literally
  if grep -q "^$1=" "$3"; then K="$1" V="$2" perl -pi -e 's/^\Q$ENV{K}\E=.*/$ENV{K}=$ENV{V}/' "$3"; else printf '%s=%s\n' "$1" "$2" >> "$3"; fi
}
token=$(get SPAREKEY_BRAIN_TOKEN "$brain"); token=${token:-$(get SPAREKEY_BRAIN_TOKEN "$api")}
token=${token:-$(openssl rand -hex 32)}
put SPAREKEY_BRAIN_TOKEN "$token" "$brain"
put SPAREKEY_BRAIN_TOKEN "$token" "$api"
if [ -z "$(get PUSH_PRIVATE_KEY "$api")" ]; then
  keys=$(node -e "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pub=k.publicKey.export({format:'jwk'}),pri=k.privateKey.export({format:'jwk'});const b=(s)=>Buffer.from(s,'base64url');
console.log(Buffer.concat([Buffer.from([4]),b(pub.x),b(pub.y)]).toString('base64url')+' '+pri.d)")
  put PUSH_PUBLIC_KEY "${keys% *}" "$api"
  put PUSH_PRIVATE_KEY "${keys#* }" "$api"
  echo "generated Web Push keys in $api"
fi
[ -n "$(get SPAREKEY_OFFICE_EMAIL "$api")" ] || put SPAREKEY_OFFICE_EMAIL "office@sparekey.localhost" "$api"
[ -n "$(get SPAREKEY_SETUP_TOKEN "$api")" ] || put SPAREKEY_SETUP_TOKEN "$(openssl rand -hex 24)" "$api"
# the guest app and the brain both need speech; reuse the brain's Gradium key for the SpareKey API if it has none
gk=$(get GRADIUM_API_KEY "$brain")
[ -n "$(get GRADIUM_API_KEY "$api")" ] || [ -z "$gk" ] || put GRADIUM_API_KEY "$gk" "$api"
