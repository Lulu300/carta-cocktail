#!/usr/bin/env bash
# Sourced by both smoke scripts. The launcher sets COMPOSE_FILE for every call.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
export BACKEND_SERVICE=carta-cocktail-backend
export FRONTEND_SERVICE=carta-cocktail-frontend

check_stack() {
  node scripts/test-stack/stack.mjs smoke
}

compose() {
  docker compose -p "$COMPOSE_PROJECT_NAME" "$@"
}

check_stack
