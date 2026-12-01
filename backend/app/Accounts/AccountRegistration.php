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
            'email' => ['bail', 'required', 'string', 'max:254', 'email:rfc', function ($field, $value, $fail) {
                [$local, $domain] = explode('@', $value, 2);
                $allowed = strtolower(config('document_auth.email_domain'));
                if ($domain !== $allowed || preg_match(config('document_auth.email_local_pattern'), $local) !== 1) {
                    $fail("Ievadiet darba e-pastu paredzētajā formātā vards.uzvards@$allowed.");
                }
            }],
            'password' => self::passwordRules(),
        ];
    }

    public static function passwordRules(): array
    {
        return ['required', 'string', 'min:12', 'max:1024', 'confirmed'];
    }

    public function create(array $values): User
    {
        $user = new User;
        // Enforce uniqueness even when local setup has skipped index initialization.
        $user->getConnection()->getMongoDB()->selectCollection('users')->createIndex(['email' => 1], ['unique' => true]);
        $user->fill(Arr::except($values, ['password', 'password_confirmation']))->forceFill([
            'password' => Hash::driver('argon2id')->make($values['password']),
            'email_verified_at' => null,
            'role' => 'employee',
            'isActive' => true,
            'lastLoginAt' => app()->isProduction() ? null : now(),
            'sessionVersion' => Str::random(40),
        ])->save();

        return $user;
    }
}
