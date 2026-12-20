#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  init)
    : "${2:?请提供管理员邮箱}"
    [[ "$2" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || exit 2
    umask 077
    set -C
    db=$(openssl rand -hex 24)
    token=$(openssl rand -hex 32)
    admin=$(openssl rand -hex 16)
    printf 'TK_ADMIN_EMAIL=%s\nTK_DB_PASSWORD=%s\nTK_SECRET=%s\nTK_ADMIN_PASSWORD=%s\n' "$2" "$db" "$token" "$admin" > .env.lite
    echo '已生成 .env.lite，请妥善保存并在首次登录后修改管理员密码。'
    ;;
  build)
    docker build -f backend/Dockerfile --build-arg VITE_API_URL= -t "${TK_IMAGE:-tk-erp:local}" .
    ;;
  up|down|ps|logs|config)
    test -f .env.lite || { echo '请先初始化 .env.lite'; exit 1; }
    args=("$1")
    case "$1" in
      up) args+=( -d --wait ) ;;
      config) args+=( --quiet ) ;;
    esac
    docker compose --env-file .env.lite -f compose.lite.yml "${args[@]}"
    ;;
  *) echo '用法：bash scripts/tk-lite.sh init 管理员邮箱 | build | up | ps | logs | down | config'; exit 2 ;;
esac
