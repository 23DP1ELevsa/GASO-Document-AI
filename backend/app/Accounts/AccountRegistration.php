<?php

namespace App\Accounts;

use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

final class AccountRegistration
{
    public static function rules(): array
    {
        return [
            'firstName' => ['required', 'string', 'max:80'],
            'lastName' => ['required', 'string', 'max:80'],
            'email' => self::emailRules(),
            'password' => self::passwordRules(),
        ];
    }

    public static function emailRules(): array
    {
        return ['bail', 'required', 'string', 'max:254', 'email:rfc', function ($field, $value, $fail) {
            $at = strrpos($value, '@');
            $allowed = strtolower(trim((string) config('document_auth.email_domain')));
            if ($allowed === '' || substr($value, $at + 1) !== $allowed
                || preg_match(config('document_auth.email_local_pattern'), substr($value, 0, $at)) !== 1) {
                $fail('Ievadiet atļautu darba e-pasta adresi formātā vards.uzvards.');
            }
        }];
    }

    public static function passwordRules(): array
    {
        return ['required', 'string', 'min:12', 'max:1024', 'confirmed'];
    }

    public function create(array $values, bool $signedIn = false): User
    {
        $user = new User;
        $connection = $user->getConnection();
        if (! $connection->getSession()?->isInTransaction()) {
            // Production initializes this index before accepting requests.
            $connection->getMongoDB()->selectCollection('users')->createIndex(['email' => 1], ['unique' => true]);
        }
        $user->fill(Arr::except($values, ['password', 'password_confirmation']))->forceFill([
            'password' => Hash::driver('argon2id')->make($values['password']),
            'email_verified_at' => null,
            'role' => 'employee',
            'isActive' => true,
            'lastLoginAt' => $signedIn || ! app()->isProduction() ? now() : null,
            'sessionVersion' => Str::random(40),
        ])->save();

        return $user;
    }
}
