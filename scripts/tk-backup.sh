#!/usr/bin/env bash
# Only restore trusted dumps. Nothing here replaces the running database.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
docker_cmd=(docker)
if ! docker info >/dev/null 2>&1; then
  sudo -v
  docker_cmd=(sudo docker)
fi
db() {
  "${docker_cmd[@]}" compose --env-file .env.lite -f compose.lite.yml exec -T db "$@"
}
case "${1:-backup}" in
  backup)
    mkdir -p backups
    file=$(mktemp "backups/tk-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
    trap 'rm -f -- "$file"' EXIT
    db pg_dump -U tk -Fc tk >"$file"
    db pg_restore -l <"$file" >/dev/null
    mv "$file" "$file.dump"
    trap - EXIT
    printf '%s\n' "$file.dump"
    ;;
  verify)
    file=${2:?请提供可信的本机备份路径}
    test -s "$file" || { echo '备份不存在或为空' >&2; exit 1; }
    scratch="tk_check_$(date +%s)_$$_${RANDOM}"
    db createdb -U tk -T template0 "$scratch"
    trap 'db dropdb -U tk "$scratch"' EXIT
    db pg_restore --exit-on-error --no-owner --no-acl -U tk -d "$scratch" <"$file"
    version=$(db psql -X -v ON_ERROR_STOP=1 -U tk -d "$scratch" -Atc 'SELECT version_num FROM alembic_version')
    test -n "$version"
    printf '恢复验证通过，数据库版本 %s\n' "$version"
    ;;
  *) echo '用法: tk-backup.sh backup | verify backups/文件.dump' >&2; exit 2 ;;
esac
