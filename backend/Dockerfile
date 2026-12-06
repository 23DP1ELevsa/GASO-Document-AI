FROM composer:2 AS composer

FROM php:8.4-apache-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends libssl-dev unzip \
    && pecl install mongodb-2.5.9 \
    && docker-php-ext-enable mongodb \
    && docker-php-ext-install opcache \
    && rm -rf /var/lib/apt/lists/* /tmp/pear

COPY --from=composer /usr/bin/composer /usr/local/bin/composer
WORKDIR /var/www/html
COPY . .

RUN mkdir -p bootstrap/cache storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs \
    && COMPOSER_ALLOW_SUPERUSER=1 composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader \
    && composer check-platform-reqs --no-dev \
    && php -r 'exit(defined("PASSWORD_ARGON2ID") ? 0 : 1);' \
    && chown -R www-data:www-data bootstrap/cache storage

COPY docker/apache.conf /etc/apache2/sites-available/000-default.conf
COPY docker/php.ini /usr/local/etc/php/conf.d/production.ini
ENV PORT=8080
# Resolve Debian's enabled configuration at build time so runtime symlinks cannot add modules.
RUN a2dismod mpm_event mpm_worker \
    && a2enmod mpm_prefork \
    && cd /etc/apache2 \
    && printf 'Listen ${PORT}\n' > ports.conf \
    && while IFS= read -r line; do \
        case "$line" in \
            'IncludeOptional '*-enabled/*) \
                pattern=${line#IncludeOptional }; \
                for file in $pattern; do \
                    [ -f "$file" ] || continue; \
                    printf 'Include "%s"\n' "$(readlink -f "$file")"; \
                done ;; \
            *) printf '%s\n' "$line" ;; \
        esac; \
    done < apache2.conf > gaso.conf \
    && apache2-foreground -d /etc/apache2 -f /etc/apache2/gaso.conf -t
EXPOSE 8080
CMD ["sh", "/var/www/html/docker/start.sh"]
