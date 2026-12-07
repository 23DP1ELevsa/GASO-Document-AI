<?php

namespace App\Accounts;

use Illuminate\Support\Facades\DB;
use MongoDB\BSON\UTCDateTime;
use MongoDB\Collection;

final class AccountInvitations
{
    public const CODE_LENGTH = 32;

    public function create(string $email): string
    {
        $code = bin2hex(random_bytes(intdiv(self::CODE_LENGTH, 2)));
        $this->collection()->insertOne([
            '_id' => hash('sha256', $code),
            'email' => $email,
            'expiresAt' => new UTCDateTime(now()->addWeek()),
        ]);

        return $code;
    }

    public function redeem(string $email, string $code): bool
    {
        $result = $this->collection()->deleteOne([
            '_id' => hash('sha256', strtolower($code)),
            'email' => $email,
            'expiresAt' => ['$gt' => new UTCDateTime(now())],
        ], ['session' => DB::connection('mongodb')->getSession()]);

        return $result->getDeletedCount() === 1;
    }

    private function collection(): Collection
    {
        return DB::connection('mongodb')->getMongoDB()->selectCollection('account_invitations');
    }
}
