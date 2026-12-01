<?php

return [
    'paths' => ['api/*'],
    'allowed_methods' => ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    'allowed_origins' => env('APP_ENV', 'production') === 'production' ? [config('api_access.origin')] : [],
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['Accept', 'Authorization', 'Content-Type', 'X-GASO-Storage'],
    'exposed_headers' => ['X-Content-SHA256', 'Retry-After'],
    'max_age' => 600,
    'supports_credentials' => false,
];
