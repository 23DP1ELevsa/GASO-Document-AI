#!/usr/bin/env bash
set -euo pipefail
umask 077

source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
port="${1:-8000}"
checkout_id="$(printf '%s' "$source_dir" | sha256sum | cut -c1-16)"
runtime="${XDG_CACHE_HOME:-$HOME/.cache}/gaso-laravel/$checkout_id"

if [[ ! -r "$source_dir/.env" ]]; then
    printf 'Create %s/.env before starting Laravel.\n' "$source_dir" >&2
    exit 1
fi

mkdir -p "$runtime/bootstrap/cache"
exec 9>"$runtime/.server.lock"
if ! flock -n 9; then
    printf 'Laravel is already running from this checkout.\n' >&2
    exit 1
fi

# Copy source and dependencies to Linux storage. The existing config and session files
# stay in the checkout so switching launch commands preserves active sessions.
rsync -rlt --delete --exclude=/bootstrap/cache/ --exclude='/database/*.sqlite*' \
    "$source_dir"/{app,bootstrap,config,database,public,resources,routes} "$runtime/"
cp "$source_dir"/{artisan,composer.json,composer.lock} "$runtime/"
ln -sfnT "$source_dir/.env" "$runtime/.env"
ln -sfnT "$source_dir/storage" "$runtime/storage"
for database in "$source_dir"/database/*.sqlite; do
    [[ -f "$database" ]] && ln -sfn "$database" "$runtime/database/${database##*/}"
done
cd "$runtime"
if [[ ! -f vendor/autoload.php ]] || ! cmp -s composer.lock .installed-composer.lock; then
    if [[ ! -f vendor/autoload.php && -f "$source_dir/vendor/autoload.php" ]]; then
        rsync -rlt "$source_dir/vendor/" vendor/
    fi
    composer install --no-interaction --prefer-dist
    cp composer.lock .installed-composer.lock
fi

printf 'Serving Laravel from %s\n' "$runtime"
export PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-4}"
exec php artisan serve --host=127.0.0.1 --port="$port" --no-reload
