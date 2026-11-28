#!/usr/bin/env bash
# Submit one exact, pushed commit to Cloud Build.
#   PROJECT=<project-id> cloudbuild/submit.sh ci|release <40-character-sha>
# The source is a `git archive` of that commit from a fresh mirror of the remote plus a
# credential-free bundle of every remote ref. The working tree (and any .env in it) is never
# read. The build config also comes from the archive, so the reviewed commit defines its own CI.
set -Eeuo pipefail
die() {
  echo "submit: $*" >&2
  exit 1
}
[[ $# -eq 2 ]] || die "usage: PROJECT=<project-id> $0 ci|release <sha>"
kind=$1 sha=$2
[[ $kind == ci || $kind == release ]] || die "choose ci or release"
[[ $sha =~ ^[0-9a-f]{40}$ ]] || die "pass the full 40-character commit SHA"
project=${PROJECT:?set PROJECT to the Google Cloud project ID}
region=${REGION:-europe-west3}
remote=${REMOTE_URL:-$(git remote get-url origin)}
gcloud=${GCLOUD:-gcloud}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# A fresh mirror holds only what the remote has: branches, tags and pull request heads.
git clone --quiet --mirror "$remote" "$work/mirror.git"
[[ $(git -C "$work/mirror.git" rev-parse --is-shallow-repository) == false ]] || die "$remote returned shallow history"
git -C "$work/mirror.git" cat-file -e "$sha^{commit}" 2>/dev/null || die "$sha is not on $remote; push it first"
if [[ $kind == release ]] && ! git -C "$work/mirror.git" merge-base --is-ancestor "$sha" refs/heads/main; then
  die "release builds take commits from main only"
fi

mkdir "$work/src"
git -C "$work/mirror.git" archive "$sha" | tar -x -C "$work/src"
# Tracked files only, but refuse local configuration and state outright.
leaks=$(find "$work/src" \( -name .env -o -name '.env.*' -o -name '*.tfstate' -o -name '*.tfstate.*' -o -name '*.tfvars' -o -name '*.tfplan' \) ! -name .env.example)
[[ -z $leaks ]] || die "refusing to upload: ${leaks//$work\/src\//}"
git -C "$work/mirror.git" bundle create --quiet "$work/src/history.bundle" --all
git -C "$work/mirror.git" bundle verify --quiet "$work/src/history.bundle" 2>/dev/null || die "the history bundle does not verify"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="$work/source.tgz"
tar -C "$work/src" -czf "$archive" .
object="gs://$project-cb-source/$kind/$sha-$stamp.tgz"
"$gcloud" storage cp --quiet --if-generation-match=0 "$archive" "$object"

substitutions="_COMMIT_SHA=$sha"
[[ $kind == ci ]] || substitutions+=",_RELEASE_BUCKET=$project-gce-releases"
echo "submit: $kind for $sha, source $object (sha256 $(sha256sum "$archive" | cut -d' ' -f1))"
"$gcloud" builds submit "$object" \
  --project="$project" --region="$region" \
  --config="$work/src/cloudbuild/$kind.yaml" \
  --service-account="projects/$project/serviceAccounts/cb-$kind@$project.iam.gserviceaccount.com" \
  --gcs-log-dir="gs://$project-cb-logs/$kind" \
  --substitutions="$substitutions"
