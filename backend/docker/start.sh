#!/bin/sh
set -eu

su -s /bin/sh www-data -c 'php artisan config:cache && php artisan production:prepare && php artisan route:cache'
exec apache2-foreground
