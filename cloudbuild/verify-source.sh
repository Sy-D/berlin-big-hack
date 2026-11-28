#!/usr/bin/env bash
# First step of every Cloud Build run. Proves that the uploaded source is exactly commit
# $_COMMIT_SHA from the full-history bundle that submit.sh added, then stages a clean copy
# for the scanners. Usage: verify-source.sh ci|release
set -Eeuo pipefail
mode=${1:?usage: verify-source.sh ci|release}
commit=${_COMMIT_SHA:-}
# Cloud Build paths; the overrides exist for local drills.
workspace=${WORKSPACE:-/workspace} history=${HISTORY:-/history} clean=${CLEAN:-/clean}
cd "$workspace"
if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "Set _COMMIT_SHA to a full 40-character commit SHA." >&2
  exit 1
fi
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'
git init --quiet --bare "$history"
git -C "$history" bundle verify --quiet "$workspace/history.bundle" 2>/dev/null
git -C "$history" fetch --quiet "$workspace/history.bundle" '+refs/*:refs/*'
if [[ $(git -C "$history" rev-parse --is-shallow-repository) != false ]]; then
  echo "The history bundle is shallow." >&2
  exit 1
fi
git -C "$history" cat-file -e "$commit^{commit}"
if [[ $mode == release ]] && ! git -C "$history" merge-base --is-ancestor "$commit" refs/heads/main; then
  echo "Release builds take commits from main only." >&2
  exit 1
fi

# Compare every tracked path with the uploaded tree; the bundle is the only extra file.
export GIT_DIR=$history GIT_WORK_TREE=$workspace GIT_INDEX_FILE=$history/verify.index
git read-tree "$commit"
git update-index -q --really-refresh || true
if ! git diff-files --quiet; then
  git diff-files --name-status >&2
  echo "The uploaded source differs from $commit." >&2
  exit 1
fi
extra=$(git ls-files --others)
if [[ $extra != history.bundle ]]; then
  printf 'Unexpected files in the upload:\n%s\n' "$extra" >&2
  exit 1
fi
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE

if [[ -d $clean ]]; then
  tar --exclude=./history.bundle -cf - . | tar -xf - -C "$clean"
fi
printf '{"event":"build.source_verified","mode":"%s","commit":"%s","refs":%s}\n' \
  "$mode" "$commit" "$(git -C "$history" for-each-ref | wc -l)"
