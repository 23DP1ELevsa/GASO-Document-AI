<?php

namespace App\Http\Controllers;

use App\Accounts\AccountInvitations;
use App\Accounts\AccountRegistration;
use App\Accounts\AccountSessions;
use App\DocumentStorage\DocumentStorage;
use App\Models\PersonalAccessToken;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use MongoDB\Driver\Exception\BulkWriteException;

final class AccountController extends Controller
{
    private const LOGIN_ERROR = 'Darba e-pasts vai parole nav pareiza, vai konts ir deaktivizēts.';

    private const DUMMY_HASH = '$argon2id$v=19$m=65536,t=4,p=1$U1E5QXVuTTd6RTZBQ2RWYQ$kHbOisyGLMOcJFJ0yt701JJnYl+/O/B9fAVrnbh+kPU';

    public function __construct(private readonly AccountSessions $sessions) {}

    public static function normalizeEmail(mixed $value): mixed
    {
        return is_string($value) ? strtolower(trim($value)) : $value;
    }

    public function register(Request $request, AccountRegistration $registration, AccountInvitations $invitations)
    {
        $request->merge(['email' => self::normalizeEmail($request->input('email'))]);
        foreach (['firstName', 'lastName'] as $field) {
            if (is_string($request->input($field))) {
                $request->merge([$field => trim($request->input($field))]);
            }
        }
        $mobile = $request->routeIs('account.mobile.register');
        $rules = AccountRegistration::rules();
        if ($mobile) {
            $rules['invitation_code'] = ['bail', 'required', 'string', 'size:'.AccountInvitations::CODE_LENGTH, 'regex:/^[0-9a-fA-F]+$/D'];
        }
        $values = $request->validate($rules, $this->messages());
        try {
            if ($mobile) {
                $connection = (new User)->getConnection();
                $session = $connection->transaction(function () use ($registration, $invitations, $values) {
                    if (! $invitations->redeem($values['email'], $values['invitation_code'])) {
                        return null;
                    }

                    // The invitation, user and bearer token commit together.
                    return $this->mobileSession($registration->create($values, signedIn: true), 201);
                }, 3);

                if ($session === null) {
                    $this->rejectField('invitation_invalid', 'invitation_code', 'Uzaicinājuma kods nav derīgs.');
                }

                return $session;
            }

            $user = $registration->create($values);
        } catch (BulkWriteException $error) {
            if ($error->getCode() !== 11000) {
                throw $error;
            }
            $this->rejectField('email_taken', 'email', 'Šī darba e-pasta adrese jau ir reģistrēta.');
        } finally {
            if (isset($connection) && $connection->transactionLevel() > 0) {
                $connection->rollBack();
            }
        }
        $this->sessions->start($request, $user);

        return response()->json($this->profile($user), 201);
    }

    public function login(Request $request)
    {
        $request->merge(['email' => self::normalizeEmail($request->input('email'))]);
        $values = $request->validate([
            'email' => ['required', 'string', 'max:254', 'email:rfc'],
            'password' => ['required', 'string', 'max:1024'],
        ], $this->messages());
        $user = User::where('email', $values['email'])->first();
        if (! Hash::driver('argon2id')->check($values['password'], $user?->password ?? self::DUMMY_HASH)
            || ! $user?->isActive) {
            $this->rejectField('credentials_invalid', 'email', self::LOGIN_ERROR);
        }
        $user->forceFill(['lastLoginAt' => now()])->save();
        if ($request->routeIs('account.mobile.login')) {
            return $this->mobileSession($user);
        }
        $this->sessions->start($request, $user);

        return response()->json($this->profile($user));
    }

    public function me(Request $request)
    {
        return response()->json($this->profile($request->user()));
    }

    public function stats(DocumentStorage $storage)
    {
        return response()->json($storage->counts());
    }

    public function logout(Request $request)
    {
        if ($request->routeIs('account.mobile.logout')) {
            $token = $request->user()->currentAccessToken();
            abort_unless($token instanceof PersonalAccessToken, 401);
            $token->delete();

            return response()->noContent();
        }
        $this->sessions->revoke($request);
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    public function password(Request $request)
    {
        $values = $request->validate([
            'current_password' => ['required', 'string', 'max:1024'],
            'password' => AccountRegistration::passwordRules(),
        ], $this->messages());
        $user = $request->user();
        if (! Hash::driver('argon2id')->check($values['current_password'], $user->password)) {
            $this->rejectField('current_password_invalid', 'current_password', 'Pašreizējā parole nav pareiza.');
        }

        return $this->rotate($request, ['password' => Hash::driver('argon2id')->make($values['password'])]);
    }

    public function revoke(Request $request)
    {
        return $this->rotate($request);
    }

    private function rejectField(string $code, string $field, string $message): never
    {
        $error = ValidationException::withMessages([$field => $message]);
        $error->response = response()->json([
            'error' => ['code' => $code, 'fields' => [$field => $code]],
            'errors' => [$field => [$message]],
        ], 422)->header('Cache-Control', 'no-store');
        throw $error;
    }

    private function rotate(Request $request, array $changes = [])
    {
        $user = $request->user();
        $previousVersion = $user->sessionVersion;
        $changes['sessionVersion'] = Str::random(40);
        if (User::whereKey($user->getKey())->where('sessionVersion', $previousVersion)
            ->where('isActive', true)->update($changes) !== 1) {
            abort(401);
        }
        $user->tokens()->where('sessionVersion', $previousVersion)->delete();
        $user->forceFill($changes);
        if ($request->routeIs('account.mobile.password', 'account.mobile.revoke')) {
            return $this->mobileSession($user);
        }
        $this->sessions->start($request, $user);

        return response()->noContent();
    }

    private function mobileSession(User $user, int $status = 200)
    {
        return response()->json([
            'user' => $this->profile($user),
            'token' => $user->issueDeviceToken('Android')->plainTextToken,
        ], $status);
    }

    private function profile(User $user): array
    {
        return [
            'id' => (string) $user->getAuthIdentifier(),
            'firstName' => $user->firstName,
            'lastName' => $user->lastName,
            'email' => $user->email,
            'role' => $user->role,
            'createdAt' => $user->created_at?->toISOString(),
            'emailVerifiedAt' => $user->email_verified_at?->toISOString(),
        ];
    }

    private function messages(): array
    {
        return [
            'required' => 'Aizpildiet šo lauku.',
            'string' => 'Ievadiet tekstu.',
            'max' => 'Lauks drīkst saturēt ne vairāk kā :max rakstzīmes.',
            'email.email' => 'Ievadiet derīgu darba e-pasta adresi.',
            'password.min' => 'Parolei jābūt vismaz 12 rakstzīmes garai.',
            'password.confirmed' => 'Paroles nesakrīt.',
            'invitation_code.size' => 'Uzaicinājuma kods nav derīgs.',
            'invitation_code.regex' => 'Uzaicinājuma kods nav derīgs.',
        ];
    }
}
