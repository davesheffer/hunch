#!/usr/bin/env bash
# Deploys a version: scripts/deploy.sh staging|production VERSION
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# -ne 2 ]]; then
  echo "Usage: scripts/deploy.sh staging|production VERSION" >&2
  exit 2
fi
environment=$1
version=$2

VERSION=$version python3 tools/render.py "$environment" | kubectl apply -f -
namespace=$(VERSION=$version python3 tools/render.py "$environment" | awk '/namespace:/ { print $2; exit }')
for name in api worker; do
  kubectl -n "$namespace" rollout status "deployment/$name" --timeout=5m
done
echo "$version runs in $environment"
