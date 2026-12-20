#!/usr/bin/env bash
# Gives each pull request's Vercel preview the address pr-<number>.usestudy.app.
#
# Vercel's GitHub app builds every pull request on a generated *.vercel.app URL and reports it in
# a "Vercel" commit status whose link ends in the deployment's ID. `assign` checks that the
# deployment belongs to the study project and was built from the reported commit, which must
# still be the head of an open pull request from this repository, then points the subdomain at it
# and updates one comment on the pull request. `remove` deletes the subdomain when the pull
# request closes. usestudy.app uses Vercel's nameservers, so a subdomain needs no DNS record.
#
# Environment: VERCEL_TOKEN, VERCEL_TEAM_ID, VERCEL_PROJECT_ID, DOMAIN, GH_TOKEN and GH_REPO;
# `assign` also reads SHA and TARGET_URL from the status, `remove` reads PR from the pull request.
set -euo pipefail

marker='<!-- preview-domain -->'

vercel() {
  local method=$1 path=$2
  shift 2
  curl --silent --show-error --fail-with-body --request "$method" \
    --header "Authorization: Bearer $VERCEL_TOKEN" \
    --header 'Content-Type: application/json' \
    "https://api.vercel.com$path?teamId=$VERCEL_TEAM_ID" "$@"
}

host() {
  echo "pr-$1.$DOMAIN"
}

assign() {
  local id=${TARGET_URL##*/}
  if [[ ! $id =~ ^(dpl_)?[A-Za-z0-9]+$ ]]; then
    echo "::error::The Vercel status links to $TARGET_URL, which names no deployment."
    exit 1
  fi
  id=dpl_${id#dpl_}

  local pr
  pr=$(gh api "repos/$GH_REPO/commits/$SHA/pulls" --jq "[.[] | select(.state == \"open\"
    and .head.sha == \"$SHA\" and .head.repo.full_name == \"$GH_REPO\") | .number] | first // empty")
  if [[ -z $pr ]]; then
    echo "$SHA is not the head of an open pull request from $GH_REPO; nothing to assign."
    return
  fi

  local deployment
  deployment=$(vercel GET "/v13/deployments/$id")
  if ! jq --exit-status --arg project "$VERCEL_PROJECT_ID" --arg sha "$SHA" '
      .projectId == $project and .meta.githubCommitSha == $sha and .readyState == "READY"
    ' <<<"$deployment" >/dev/null; then
    echo "::error::Deployment $id is not a ready build of $SHA in the study project."
    exit 1
  fi

  local alias
  alias=$(host "$pr")
  vercel POST "/v2/deployments/$id/aliases" --data "$(jq -n --arg alias "$alias" '{alias: $alias}')" >/dev/null
  echo "https://$alias now serves $(jq -r .url <<<"$deployment")."

  local body comment
  body=$(printf '%s\n**Preview:** https://%s\n\nBuilt from %s; the address follows each new commit and is removed when the pull request closes.\n' \
    "$marker" "$alias" "$SHA")
  comment=$(gh api "repos/$GH_REPO/issues/$pr/comments?per_page=100" \
    --jq "[.[] | select(.user.login == \"github-actions[bot]\" and (.body | startswith(\"$marker\"))) | .id] | first // empty")
  if [[ -n $comment ]]; then
    gh api --method PATCH "repos/$GH_REPO/issues/comments/$comment" --raw-field body="$body" >/dev/null
  else
    gh api --method POST "repos/$GH_REPO/issues/$pr/comments" --raw-field body="$body" >/dev/null
  fi
}

remove() {
  local alias status
  alias=$(host "$PR")
  status=$(curl --silent --output /dev/null --write-out '%{http_code}' --request DELETE \
    --header "Authorization: Bearer $VERCEL_TOKEN" \
    "https://api.vercel.com/v2/aliases/$alias?teamId=$VERCEL_TEAM_ID")
  case $status in
    200) echo "Removed https://$alias." ;;
    404) echo "https://$alias was never assigned." ;;
    *)
      echo "::error::Vercel answered $status when removing $alias."
      exit 1
      ;;
  esac
}

if [[ -z ${VERCEL_TOKEN:-} ]]; then
  echo "::error::Add a VERCEL_TOKEN repository secret (a Vercel access token for the study project's team) to give previews their usestudy.app address."
  exit 1
fi

case "${1:-}" in
  assign) assign ;;
  remove) remove ;;
  *)
    echo "usage: $0 assign|remove" >&2
    exit 64
    ;;
esac
