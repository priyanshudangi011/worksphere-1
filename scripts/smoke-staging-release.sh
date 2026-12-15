#!/usr/bin/env bash
set -euo pipefail

[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]]
[[ "$(jq -er .commit release-images.json)" == "$RELEASE_SHA" ]]
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
project="worksphere-ci-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
compose=(docker compose --env-file /dev/null -p "$project" -f docker-compose.yml -f docker-compose.staging.yml -f docker-compose.release-images.yml)

export RELEASE_API_IMAGE RELEASE_WEB_IMAGE RELEASE_ANALYTICS_IMAGE
RELEASE_API_IMAGE=$(jq -er .images.api release-images.json)
RELEASE_WEB_IMAGE=$(jq -er .images.web release-images.json)
RELEASE_ANALYTICS_IMAGE=$(jq -er .images.analytics release-images.json)
prefix="ghcr.io/${GITHUB_REPOSITORY,,}"
for name in api web analytics; do
  ref=$(jq -er --arg name "$name" '.images[$name]' release-images.json)
  [[ "$ref" == "$prefix-$name@sha256:"* && "$ref" =~ @sha256:[a-f0-9]{64}$ ]]
done

cleanup() {
  "${compose[@]}" stop >/dev/null 2>&1 || true
  docker logout ghcr.io >/dev/null 2>&1 || true
}
trap cleanup EXIT
printf '%s' "$REGISTRY_TOKEN" | docker login ghcr.io --username "$GITHUB_ACTOR" --password-stdin
unset REGISTRY_TOKEN
for ref in "$RELEASE_API_IMAGE" "$RELEASE_WEB_IMAGE" "$RELEASE_ANALYTICS_IMAGE"; do
  docker pull "$ref"
  [[ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$ref")" == "$RELEASE_SHA" ]]
done

export JWT_SECRET ANALYTICS_SERVICE_SECRET WORKSPHERE_POSTGRES_PASSWORD
for key in JWT_SECRET ANALYTICS_SERVICE_SECRET WORKSPHERE_POSTGRES_PASSWORD; do
  printf -v "$key" '%s' "$(openssl rand -hex 32)"
  echo "::add-mask::${!key}"
done
export STORAGE_DRIVER=local RESEND_API_KEY=
"${compose[@]}" up -d --no-build --wait --wait-timeout 120
"${compose[@]}" exec -T api npm run db:deploy
curl --fail --silent --show-error --max-time 10 http://localhost:53100/login >/dev/null
curl --fail --silent --show-error --max-time 10 http://localhost:53100/api/v1/ready >/dev/null
curl --fail --silent --show-error --max-time 10 http://localhost:58100/ready >/dev/null
test "$(curl --silent --show-error --max-time 10 --output /dev/null --write-out '%{http_code}' http://localhost:53100/api/v1/admin/summary)" = 401
printf 'PASS %s: digest pulls and image revision labels verified; staging migrations, login, readiness and anonymous boundary passed.\n' "$RELEASE_SHA" | tee staging-smoke.txt
