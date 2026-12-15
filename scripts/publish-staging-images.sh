#!/usr/bin/env bash
set -euo pipefail

[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]]
[[ "$SOURCE_CI_RUN" =~ ^[0-9]+$ ]]
[[ "$(git rev-parse HEAD)" == "$RELEASE_SHA" ]]

export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
printf '%s' "$REGISTRY_TOKEN" | docker login ghcr.io --username "$GITHUB_ACTOR" --password-stdin
unset REGISTRY_TOKEN

prefix="ghcr.io/${GITHUB_REPOSITORY,,}"
image_digest() {
  local name=$1 dockerfile=$2 context=$3
  shift 3
  local image="$prefix-$name:sha-$RELEASE_SHA" output ref
  if output=$(docker manifest inspect "$image" 2>&1); then
    echo "Reusing the existing commit tag for $name." >&2
  elif grep -qiE 'no such manifest|manifest unknown|name unknown' <<< "$output"; then
    docker build --label "org.opencontainers.image.source=https://github.com/$GITHUB_REPOSITORY" \
      --label "org.opencontainers.image.revision=$RELEASE_SHA" \
      --file "$dockerfile" --tag "$image" "$@" "$context" >&2
    docker push "$image" >&2
  else
    echo "Could not prove the registry tag was absent for $name." >&2
    return 1
  fi
  docker pull "$image" >&2
  [[ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" == "$RELEASE_SHA" ]]
  ref=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" | grep -F "$prefix-$name@")
  [[ "$ref" =~ @sha256:[a-f0-9]{64}$ ]]
  printf '%s' "$ref"
}

api=$(image_digest api Dockerfile.api .)
web=$(image_digest web Dockerfile.web . --build-arg NEXT_PUBLIC_API_URL=http://api:4000/api/v1)
analytics=$(image_digest analytics services/analytics/Dockerfile services/analytics)
jq -n --arg sha "$RELEASE_SHA" --arg api "$api" --arg web "$web" --arg analytics "$analytics" \
  --arg source_ci_run "$SOURCE_CI_RUN" --arg staging_run "$GITHUB_RUN_ID" \
  '{commit:$sha, source_ci_run:$source_ci_run, staging_run:$staging_run, images:{api:$api,web:$web,analytics:$analytics}}' > release-images.json
