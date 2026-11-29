#!/usr/bin/env bash
# Shared secrets for the local stack, generated once and never committed:
#   SPAREKEY_BRAIN_TOKEN  the same in both .env files (brain <-> SpareKey API, server to server)
#   PUSH_PUBLIC_KEY / PUSH_PRIVATE_KEY  Web Push (VAPID) keys so the guest app can ring with the app closed
#   BRAIN_API_TOKEN  copied into the root .env (when it exists) for the web app's Vite proxy under /brain
set -euo pipefail
api=backend/sparekey-api/.env
brain=backend/case-brain/.env
get() { grep -E "^$1=.+" "$2" 2>/dev/null | head -1 | cut -d= -f2- || true; }
put() {  # put KEY VALUE FILE: replace or append, value never printed (perl: sed -i differs on macOS)
  if grep -q "^$1=" "$3"; then perl -pi -e "s|^$1=.*|$1=$2|" "$3"; else echo "$1=$2" >> "$3"; fi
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
# the guest app and the brain both need speech; reuse the brain's Gradium key for the SpareKey API if it has none
# the web app's dev proxy (bun run dev) reads the brain's operator token from the root .env
api_token=$(get BRAIN_API_TOKEN "$brain")
[ ! -f .env ] || [ -z "$api_token" ] || put BRAIN_API_TOKEN "$api_token" .env
gk=$(get GRADIUM_API_KEY "$brain")
[ -n "$(get GRADIUM_API_KEY "$api")" ] || [ -z "$gk" ] || put GRADIUM_API_KEY "$gk" "$api"
