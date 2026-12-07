<?php

namespace Tests\Feature;

use App\Accounts\AccountInvitations;
use App\Accounts\AccountRegistration;
use App\Models\PersonalAccessToken;
use App\Providers\AppServiceProvider;
use Illuminate\Cache\RateLimiter;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter as RateLimiterFacade;
use MongoDB\BSON\UTCDateTime;
use RuntimeException;
use Tests\IsolatedMongoTestCase;

class ProductionMobileAccountTest extends IsolatedMongoTestCase
{
    private const API = 'https://api.gaso-test.example';

    private const AUTH = self::API.'/api/auth/mobile/';

    private const ACCOUNT = ['email' => 'anna.tester@example.test', 'password' => 'synthetic-password-one'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance('env', 'production');
        config([
            'app.url' => self::API,
            'cors.allowed_origins' => [config('api_access.origin')],
            'sanctum.stateful' => [],
            'sanctum.guard' => [],
            'cache.default' => 'mongodb',
            'document_auth.email_domain' => 'example.test',
            'document_ai.enabled' => false,
        ]);
        app(AccountRegistration::class)->create(self::ACCOUNT + ['firstName' => 'Anna', 'lastName' => 'Tester']);
    }

    private function headers(?string $token = null): array
    {
        Auth::forgetGuards();

        return ['Origin' => config('api_access.origin')] + ($token ? ['Authorization' => 'Bearer '.$token] : []);
    }

    private function login(array $account = self::ACCOUNT): string
    {
        return $this->postJson(self::AUTH.'login', $account, $this->headers())
            ->assertOk()->assertJsonPath('user.email', self::ACCOUNT['email'])
            ->assertCookieMissing(config('session.cookie'))
            ->assertCookieMissing('XSRF-TOKEN')->json('token');
    }

    public function test_bearer_profile_sync_password_rotation_revocation_and_expiry(): void
    {
        $this->getJson('http://healthcheck.railway.app/up')->assertOk();
        $this->getJson(self::AUTH.'me', $this->headers())->assertUnauthorized();
        $first = $this->login();
        $second = $this->login();
        [$id, $secret] = explode('|', $first);
        $stored = $this->mongo->selectCollection('personal_access_tokens')->findOne(['token' => hash('sha256', $secret)]);
        $this->assertSame($id, (string) $stored['_id']);
        $this->assertInstanceOf(UTCDateTime::class, $stored['expires_at']);

        $this->getJson(self::AUTH.'me', $this->headers($first))->assertOk()->assertJsonPath('email', self::ACCOUNT['email']);
        $this->getJson(self::AUTH.'stats', $this->headers($first))->assertExactJson(['documents' => 0, 'collections' => 0]);
        $sync = self::API.'/api/storage/v1/';
        $this->getJson($sync.'status', $this->headers($first) + ['X-GASO-Storage' => '1'])
            ->assertOk()->assertHeader('Access-Control-Expose-Headers', 'X-Content-SHA256, Retry-After');
        $this->postJson($sync.'assets/check', ['hashes' => [str_repeat('a', 64)]], $this->headers($first) + ['X-GASO-Storage' => '1'])
            ->assertOk()->assertExactJson(['assets' => [], 'invalid' => []]);
        $this->postJson(self::API.'/api/document-analysis', [], $this->headers($first))
            ->assertServiceUnavailable()->assertJsonPath('error.code', 'ai_disabled');

        $updated = 'synthetic-password-two';
        $current = $this->putJson(self::AUTH.'password', [
            'current_password' => self::ACCOUNT['password'], 'password' => $updated, 'password_confirmation' => $updated,
        ], $this->headers($first))->assertOk()->json('token');
        foreach ([$first, $second] as $revoked) {
            $this->getJson(self::AUTH.'me', $this->headers($revoked))->assertUnauthorized();
        }
        $other = $this->login(array_replace(self::ACCOUNT, ['password' => $updated]));
        $replacement = $this->postJson(self::AUTH.'sessions/revoke', [], $this->headers($current))->assertOk()->json('token');
        $this->getJson(self::AUTH.'me', $this->headers($other))->assertUnauthorized();
        $other = $this->login(array_replace(self::ACCOUNT, ['password' => $updated]));
        $this->postJson(self::AUTH.'logout', [], $this->headers($replacement))->assertNoContent();
        $this->getJson(self::AUTH.'me', $this->headers($replacement))->assertUnauthorized();
        $this->getJson(self::AUTH.'me', $this->headers($other))->assertOk();
        $this->travel(config('sanctum.expiration') + 1)->minutes();
        $this->getJson(self::AUTH.'me', $this->headers($other))->assertUnauthorized();
    }

    public function test_login_throttle_persists_in_mongodb(): void
    {
        RateLimiterFacade::swap(new RateLimiter(Cache::store('mongodb')));
        $this->app->getProvider(AppServiceProvider::class)->boot();
        $invalid = array_replace(self::ACCOUNT, ['password' => 'incorrect']);
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson(self::AUTH.'login', $invalid, $this->headers())
                ->assertUnprocessable()->assertJsonPath('error.code', 'credentials_invalid');
        }
        $this->postJson(self::AUTH.'login', self::ACCOUNT, $this->headers())
            ->assertTooManyRequests()->assertHeader('Retry-After');
        $this->assertGreaterThan(0, $this->mongo->selectCollection('cache')->countDocuments());
    }

    public function test_admin_invitation_registers_and_signs_in_exactly_once(): void
    {
        $this->requireTransactions();
        $account = $this->registration();
        $exit = Artisan::call('account:create-invite', ['email' => '  IEVA.USER@EXAMPLE.TEST  ']);
        $code = trim(Artisan::output());
        $this->assertSame(0, $exit);
        $this->assertMatchesRegularExpression('/^[0-9a-f]{32}$/', $code);
        $invites = $this->mongo->selectCollection('account_invitations');
        $this->assertNull($invites->findOne(['_id' => $code]));
        $this->assertSame($account['email'], $invites->findOne(['_id' => hash('sha256', $code)])['email']);

        $submit = fn (array $changes = []) => $this->postJson(self::AUTH.'register', array_replace(
            $account, ['invitation_code' => $code], $changes
        ), $this->headers());
        $submit(['invitation_code' => ''])->assertUnprocessable()->assertJsonPath('error.fields.invitation_code', 'required');
        $submit(['email' => 'ieva.user@gaso.lv'])->assertUnprocessable()->assertJsonPath('error.fields.email', 'work_email');
        $submit(['password' => 'short', 'password_confirmation' => 'short'])
            ->assertUnprocessable()->assertJsonPath('error.fields.password', 'password_weak');
        $submit(['password_confirmation' => 'different'])
            ->assertUnprocessable()->assertJsonPath('error.fields.password', 'confirmed');
        $submit(['email' => 'rita.user@example.test'])
            ->assertUnprocessable()->assertJsonPath('error.fields.invitation_code', 'invitation_invalid');

        $response = $submit(['email' => '  IEVA.USER@EXAMPLE.TEST  ', 'invitation_code' => strtoupper($code)])
            ->assertCreated()->assertJsonPath('user.email', $account['email'])
            ->assertJsonPath('user.role', 'employee')->assertJsonPath('user.emailVerifiedAt', null)
            ->assertCookieMissing(config('session.cookie'))->assertCookieMissing('XSRF-TOKEN');
        $this->getJson(self::AUTH.'me', $this->headers($response->json('token')))
            ->assertOk()->assertExactJson($response->json('user'));
        $stored = $this->mongo->selectCollection('users')->findOne(['email' => $account['email']]);
        $this->assertTrue(Hash::driver('argon2id')->check($account['password'], $stored['password']));
        $this->assertInstanceOf(UTCDateTime::class, $stored['lastLoginAt']);
        $this->assertSame(0, $invites->countDocuments());
        $submit()->assertUnprocessable()->assertJsonPath('error.fields.invitation_code', 'invitation_invalid');
    }

    public function test_expired_invitation_is_rejected_and_duplicate_account_rolls_back_redemption(): void
    {
        $this->requireTransactions();
        $invitations = app(AccountInvitations::class);
        $existing = $invitations->create(self::ACCOUNT['email']);
        $expired = $invitations->create($this->registration()['email']);
        $this->mongo->selectCollection('account_invitations')->updateOne(
            ['_id' => hash('sha256', $expired)], ['$set' => ['expiresAt' => new UTCDateTime(now()->subMinute())]]
        );

        $this->postJson(self::AUTH.'register', $this->registration() + ['invitation_code' => $expired], $this->headers())
            ->assertUnprocessable()->assertJsonPath('error.fields.invitation_code', 'invitation_invalid');
        $this->postJson(self::AUTH.'register', array_replace($this->registration(), self::ACCOUNT, [
            'password_confirmation' => self::ACCOUNT['password'], 'invitation_code' => $existing,
        ]), $this->headers())->assertUnprocessable()->assertJsonPath('error.fields.email', 'email_taken');

        $this->assertSame(1, $this->mongo->selectCollection('users')->countDocuments());
        $this->assertSame(0, $this->mongo->selectCollection('personal_access_tokens')->countDocuments());
        $this->assertNotNull($this->mongo->selectCollection('account_invitations')->findOne(['_id' => hash('sha256', $existing)]));
    }

    public function test_failed_token_write_rolls_back_account_and_invitation(): void
    {
        $this->requireTransactions();
        $account = $this->registration();
        $code = app(AccountInvitations::class)->create($account['email']);
        PersonalAccessToken::creating(static function () {
            throw new RuntimeException('Synthetic token write failure');
        });

        $this->postJson(self::AUTH.'register', $account + ['invitation_code' => $code], $this->headers())
            ->assertInternalServerError()->assertExactJson(['error' => ['code' => 'server_error']]);
        $this->assertSame(1, $this->mongo->selectCollection('users')->countDocuments());
        $this->assertNotNull($this->mongo->selectCollection('account_invitations')->findOne(['_id' => hash('sha256', $code)]));
    }

    public function test_registration_throttle_persists_in_mongodb(): void
    {
        RateLimiterFacade::swap(new RateLimiter(Cache::store('mongodb')));
        $this->app->getProvider(AppServiceProvider::class)->boot();
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->postJson(self::AUTH.'register', [], $this->headers())->assertUnprocessable();
        }
        $this->postJson(self::AUTH.'register', [], $this->headers())
            ->assertTooManyRequests()->assertHeader('Retry-After');
        $this->assertGreaterThan(0, $this->mongo->selectCollection('cache')->countDocuments());
    }

    private function registration(): array
    {
        return [
            'firstName' => 'Ieva',
            'lastName' => 'User',
            'email' => 'ieva.user@example.test',
            'password' => 'synthetic-password-one',
            'password_confirmation' => 'synthetic-password-one',
        ];
    }

    private function requireTransactions(): void
    {
        $hello = $this->mongo->command(['hello' => 1])->toArray()[0];
        if (! isset($hello->setName)) {
            $this->markTestSkipped('Mobile registration requires a MongoDB replica set.');
        }
    }
}
