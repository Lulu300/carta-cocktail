#!/usr/bin/env bash
# The launcher runs each Docker command in a new process. Keep a tiny daemon
# state and the complete call log inside this test's private directory.
set -eu
printf '%s\n' "$*" >> "$TMPDIR/calls"
project="${COMPOSE_PROJECT_NAME:?}"
owner="${CARTA_TEST_ID:?}"
state=absent
if [[ -f "$TMPDIR/state" ]]; then state="$(cat "$TMPDIR/state")"; fi
backend=carta-cocktail-backend
frontend=carta-cocktail-frontend
port="${TEST_PORT:-41234}"

# The test starts the launcher in its own process group. A terminal sends
# Ctrl+C to that entire group, including Docker unless teardown isolates it.
interrupt_group() {
  if [[ "$SCENARIO" != "group-$1" ]]; then return; fi
  echo "$1" > "$TMPDIR/interrupted"
  trap 'exit 130' INT
  kill -INT -- "-$PPID"
}

if [[ "$1" == context ]]; then
  if [[ "$SCENARIO" == remote ]]; then echo ssh://elsewhere; else echo unix:///docker.sock; fi
  exit 0
fi

if [[ "$1" == compose ]]; then
  [[ "$2" == -p && "$3" == "$project" ]] || exit 80
  case "$4" in
    up)
      if [[ "$SCENARIO" == partial ]]; then
        echo partial > "$TMPDIR/state"
        exit 17
      fi
      echo running > "$TMPDIR/state" ;;
    port) echo "127.0.0.1:$port" ;;
    pause) echo paused > "$TMPDIR/state" ;;
    unpause) interrupt_group unpause; echo running > "$TMPDIR/state" ;;
    logs)
      # The launcher reads the quota log of nginx alone, then all the logs after a failure.
      if [[ "${!#}" == "$frontend" ]]; then cat "$TMPDIR/quota"; else echo "diagnostics $4"; fi ;;
    ps) echo "diagnostics $4" ;;
    down)
      interrupt_group down
      if [[ "$SCENARIO" == stuck ]]; then exit 19; fi
      echo absent > "$TMPDIR/state" ;;
    *) exit 81 ;;
  esac
  exit
fi

if [[ "$state" == absent ]]; then
  if [[ "$1" == volume ]]; then
    case "$SCENARIO" in
      occupied) echo "${project}_uploads|||" ;;
      unavailable) exit 18 ;;
    esac
  fi
  exit 0
fi

case "$1 $2" in
  'container ls')
    if [[ "$state" == paused ]]; then interrupt_group inventory; fi
    echo "other-backend|other|other-owner|paused"
    echo "$project-$backend-1|$project|$owner|$state"
    if [[ "$state" != partial ]]; then echo "$project-$frontend-1|$project|$owner|running"; fi ;;
  'volume ls')
    echo "${project}_db-data|$project|$owner|"
    if [[ "$SCENARIO" == foreign ]]; then owner=another-session; fi
    echo "${project}_uploads|$project|$owner|" ;;
  'network ls') echo "${project}_default|$project|$owner|" ;;
  'image ls') echo "$project-$frontend" ;;
  'image inspect') echo "$owner" ;;
  'container inspect')
    id=nginx
    if [[ "$SCENARIO" == replaced && -f "$TMPDIR/record" ]]; then id=replacement; fi
    db="${project}_db-data"
    if [[ "$SCENARIO" == wrong-port ]]; then port=80; fi
    if [[ "$SCENARIO" == wrong-db ]]; then db=someone-else; fi
    cat <<JSON
[
  { "Id": "$id", "Config": { "Labels": { "com.docker.compose.service": "$frontend" } },
    "NetworkSettings": { "Ports": { "8080/tcp": [{ "HostIp": "127.0.0.1", "HostPort": "$port" }] } } },
  { "Config": { "Labels": { "com.docker.compose.service": "$backend" } },
    "Mounts": [{ "Type": "volume", "Destination": "/app/data", "Name": "$db" },
               { "Type": "volume", "Destination": "/app/uploads", "Name": "${project}_uploads" }] }
]
JSON
    ;;
  *) exit 82 ;;
esac
