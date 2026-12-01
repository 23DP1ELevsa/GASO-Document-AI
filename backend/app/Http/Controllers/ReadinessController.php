<?php

namespace App\Http\Controllers;

use App\DocumentStorage\StorageDatabase;
use Throwable;

final class ReadinessController
{
    public function __invoke(StorageDatabase $storage)
    {
        $status = 200;
        if (app()->isProduction()) {
            try {
                $storage->database()->command(['ping' => 1])->toArray();
            } catch (Throwable) {
                $status = 503;
            }
        }

        return response()->json(['status' => $status === 200 ? 'ok' : 'unavailable'], $status)
            ->header('Cache-Control', 'no-store');
    }
}
