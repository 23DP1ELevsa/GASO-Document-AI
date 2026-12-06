#!/bin/sh
set -eu

su -s /bin/sh www-data -c 'php artisan config:cache && php artisan production:prepare && php artisan route:cache'

printf 'Apache inherited environment (presence only) APACHE_CONFDIR=%s APACHE_ENVVARS=%s APACHE_ARGUMENTS=%s APACHE_HTTPD=%s\n' \
    "${APACHE_CONFDIR:+set}" "${APACHE_ENVVARS:+set}" "${APACHE_ARGUMENTS:+set}" "${APACHE_HTTPD:+set}"
export APACHE_CONFDIR=/etc/apache2
export APACHE_ENVVARS=/etc/apache2/envvars
. "$APACHE_ENVVARS"

printf 'Apache runtime APACHE_CONFDIR=%s APACHE_ENVVARS=%s PORT=%s\n' "$APACHE_CONFDIR" "$APACHE_ENVVARS" "$PORT"
printf 'Apache runtime User=%s Group=%s RunDir=%s LockDir=%s LogDir=%s PidFile=%s\n' \
    "$APACHE_RUN_USER" "$APACHE_RUN_GROUP" "$APACHE_RUN_DIR" "$APACHE_LOCK_DIR" "$APACHE_LOG_DIR" "$APACHE_PID_FILE"
printf 'Apache directory %s/mods-enabled\n' "$APACHE_CONFDIR"
ls -l "$APACHE_CONFDIR/mods-enabled" || :
mkdir -p "$APACHE_RUN_DIR" "$APACHE_LOCK_DIR" "$APACHE_LOG_DIR"
rm -f -- "$APACHE_PID_FILE"

set -- /usr/sbin/apache2 -d "$APACHE_CONFDIR" -f "$APACHE_CONFDIR/gaso.conf" -DFOREGROUND
dump=$("$@" -M -D DUMP_INCLUDES 2>&1) || {
    printf '%s\n' "$dump" >&2
    exit 1
}
printf '%s\n' "$dump"
mpm=$(printf '%s\n' "$dump" | awk '$1 ~ /^mpm_.*_module$/ { print $1 }')
if [ "$mpm" != mpm_prefork_module ]; then
    printf '%s\n' 'Apache must load exactly one MPM (mpm_prefork_module).' >&2
    exit 1
fi

exec "$@"
