<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

final class TrustRailwayProxy
{
    public function handle(Request $request, Closure $next)
    {
        $proxy = app()->isProduction() && config('api_access.railway_proxy')
            ? $request->server('REMOTE_ADDR') : null;
        Request::setTrustedProxies($proxy ? [$proxy] : [], Request::HEADER_X_FORWARDED_PROTO);

        return $next($request);
    }
}
