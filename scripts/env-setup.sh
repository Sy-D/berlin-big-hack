#!/usr/bin/env bash
# `make env`: one .env at the repository root for every service.
#   1. creates .env from .env.example when it is missing
#   2. moves keys from older per-service files (backend/case-brain/.env, backend/sparekey-api/.env) into it, then
#      renames those files to .env.migrated so they no longer override the root file
#   3. generates the shared secrets that are still empty (brain token, Web Push keys, Neo4j and Phoenix passwords)
# Values are never printed. Run from the repository root.
set -euo pipefail
root=.env
marker='# SpareKey: one configuration file for every service.'
olds=()
# A root .env from before the shared layout (TypeScript API only) is rebuilt from the example; its values come back below.
if [ -f "$root" ] && ! grep -qF "$marker" "$root"; then mv "$root" .env.pre-shared; olds+=(.env.pre-shared); fi
[ -f "$root" ] || { cp .env.example "$root"; chmod 600 "$root"; echo "created .env from .env.example"; }
olds+=(backend/case-brain/.env backend/sparekey-api/.env)

get() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- || true; }
# put KEY VALUE: replace the key's line in .env, or append it. The value goes through the environment, not argv.
put() {
  KEY="$1" VALUE="$2" awk 'BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"]; done = 0 }
    index($0, k "=") == 1 { print k "=" v; done = 1; next } { print }
    END { if (!done) print k "=" v }' "$root" > "$root.tmp"
  cat "$root.tmp" > "$root" && rm -f "$root.tmp"
}

# Settings that belong to one service's own process stay out of the shared file.
local_only='^(PORT|HOST|DB_PATH|NODE_ENV)$'
for old in "${olds[@]}"; do
  [ -f "$old" ] || continue
  moved=0
  while IFS= read -r line; do
    case "$line" in ''|\#*) continue ;; esac
    key=${line%%=*}; value=${line#*=}
    [[ "$key" =~ ^[A-Z][A-Z0-9_]*$ ]] || continue
    [[ "$key" =~ $local_only ]] && continue
    [ -n "$value" ] || continue
    # Fill keys that are empty or still at the example's default; never overwrite a value set in .env.
    current=$(get "$key" "$root")
    [ -z "$current" ] || [ "$current" = "$(get "$key" .env.example)" ] || continue
    [ "$current" = "$value" ] && continue
    put "$key" "$value"; moved=$((moved + 1))
  done < "$old"
  if [ "$old" = .env.pre-shared ]; then
    echo "rebuilt .env in the shared layout ($moved values kept; previous file saved as .env.pre-shared)"
  else
    mv "$old" "$old.migrated"
    echo "moved $moved keys from $old into .env (old file kept as $old.migrated)"
  fi
done

need() { [ -z "$(get "$1" "$root")" ]; }
need SPAREKEY_BRAIN_TOKEN && put SPAREKEY_BRAIN_TOKEN "$(openssl rand -hex 32)"
for key in NEO4J_PASSWORD PHOENIX_SECRET PHOENIX_ADMIN_SECRET; do need "$key" && put "$key" "$(openssl rand -hex 24)"; done
if need PUSH_PRIVATE_KEY; then
  keys=$(node -e "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pub=k.publicKey.export({format:'jwk'}),pri=k.privateKey.export({format:'jwk'});const b=(s)=>Buffer.from(s,'base64url');
console.log(Buffer.concat([Buffer.from([4]),b(pub.x),b(pub.y)]).toString('base64url')+' '+pri.d)")
  put PUSH_PUBLIC_KEY "${keys% *}"
  put PUSH_PRIVATE_KEY "${keys#* }"
fi
need SPAREKEY_OFFICE_EMAIL && put SPAREKEY_OFFICE_EMAIL "office@sparekey.localhost"
chmod 600 "$root"

missing=()
for key in GEMINI_API_KEY GRADIUM_API_KEY TAVILY_API_KEY OPENROUTER_API_KEY; do need "$key" && missing+=("$key"); done
if [ ${#missing[@]} -gt 0 ]; then
  echo ".env is ready. Optional API keys still empty: ${missing[*]}"
else
  echo ".env is ready with every API key."
fi
