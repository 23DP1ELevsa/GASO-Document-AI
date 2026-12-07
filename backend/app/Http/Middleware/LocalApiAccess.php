<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

final class LocalApiAccess
{
    public function handle(Request $request, Closure $next)
    {
        if (! $request->is('api/*')) {
            return $next($request);
        }
        $origin = $request->header('Origin');
        $mobileAuth = $request->is('api/auth/mobile/*');
        if (app()->isProduction()) {
            if (! $request->isSecure()
                || $request->getHttpHost() !== parse_url(config('app.url'), PHP_URL_HOST)
                || ($origin !== null && $origin !== config('api_access.origin'))
                || ($request->is('api/auth/*') && ! $mobileAuth)) {
                return $this->deny();
            }
            if ($mobileAuth && in_array($request->method(), ['POST', 'PUT'], true)) {
                if ((int) $request->header('Content-Length', 0) > 16384 || strlen($request->getContent()) > 16384) {
                    return response()->json(['error' => ['code' => 'input_too_large']], 413)->header('Cache-Control', 'no-store');
                }
                if ($request->is('api/auth/mobile/login', 'api/auth/mobile/register', 'api/auth/mobile/password')
                    && ! $request->isJson()) {
                    return response()->json(['error' => ['code' => 'invalid_content_type']], 415)->header('Cache-Control', 'no-store');
                }
            }
        } elseif (! app()->environment(['local', 'testing'])
            || $mobileAuth
            || ! in_array($request->server('REMOTE_ADDR'), ['127.0.0.1', '::1'], true)
            || ! in_array($request->getHost(), ['localhost', '127.0.0.1', '::1', '[::1]'], true)
            || $request->header('Sec-Fetch-Site') === 'cross-site'
            || ($origin !== null && ! in_array($origin, config('document_storage.origins'), true))) {
            return $this->deny();
        }

        $response = $next($request);
        $response->headers->set('Cache-Control', 'no-store');

        return $response;
    }

    private function deny()
    {
        return response()->json(['error' => ['code' => 'access_denied']], 403)->header('Cache-Control', 'no-store');
    }
}
