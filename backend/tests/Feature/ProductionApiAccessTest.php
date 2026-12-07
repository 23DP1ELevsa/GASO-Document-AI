<?php

namespace Tests\Feature;

use Tests\TestCase;

class ProductionApiAccessTest extends TestCase
{
    private const API = 'https://api.gaso-test.example';

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance('env', 'production');
        config([
            'app.url' => self::API,
            'cors.allowed_origins' => [config('api_access.origin')],
            'sanctum.stateful' => [],
            'sanctum.guard' => [],
        ]);
    }

    public function test_production_accepts_only_the_expected_host_scheme_and_webview_origin(): void
    {
        $path = '/api/auth/mobile/me';
        $origin = config('api_access.origin');
        $this->getJson(self::API.$path, ['Origin' => $origin, 'Sec-Fetch-Site' => 'cross-site'])
            ->assertUnauthorized()
            ->assertHeader('Access-Control-Allow-Origin', $origin)
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
        $this->getJson(self::API.$path, ['Origin' => 'https://unrelated.example'])
            ->assertForbidden()->assertHeaderMissing('Access-Control-Allow-Origin');
        $this->getJson('http://api.gaso-test.example'.$path, ['X-Forwarded-Proto' => 'https'])
            ->assertForbidden();
        $this->getJson('https://unrelated.example'.$path, ['X-Forwarded-Host' => 'api.gaso-test.example'])
            ->assertForbidden();

        config(['api_access.railway_proxy' => true]);
        $this->getJson('http://api.gaso-test.example'.$path, ['X-Forwarded-Proto' => 'https'])
            ->assertUnauthorized();
        $this->getJson('http://unrelated.example'.$path, [
            'X-Forwarded-Proto' => 'https', 'X-Forwarded-Host' => 'api.gaso-test.example',
        ])->assertForbidden();
    }

    public function test_preflight_supports_mobile_registration_and_gridfs_while_browser_registration_is_blocked(): void
    {
        $origin = config('api_access.origin');
        $this->options(self::API.'/api/storage/v1/assets/check', [], [
            'Origin' => $origin,
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'authorization,content-type,x-gaso-storage',
        ])->assertNoContent()->assertHeader('Access-Control-Allow-Origin', $origin)
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
        $this->postJson(self::API.'/api/auth/register')->assertForbidden();
        $this->getJson(self::API.'/api/auth/csrf-cookie')->assertForbidden();
        $register = self::API.'/api/auth/mobile/register';
        $this->options($register, [], [
            'Origin' => $origin,
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'content-type',
        ])->assertNoContent()->assertHeader('Access-Control-Allow-Origin', $origin);
        $this->postJson($register, [], ['Origin' => $origin])
            ->assertUnprocessable()->assertJsonPath('error.fields.invitation_code', 'required');
        $this->postJson($register, [], ['Origin' => 'https://unrelated.example'])->assertForbidden();
        foreach (['login', 'register'] as $action) {
            $this->post(self::API.'/api/auth/mobile/'.$action, ['email' => 'a.b@example.test'])
                ->assertUnsupportedMediaType();
        }
    }

    public function test_readiness_sanitizes_mongodb_failure(): void
    {
        config(['document_storage.enabled' => false]);
        $this->getJson('http://healthcheck.railway.app/up')
            ->assertServiceUnavailable()->assertExactJson(['status' => 'unavailable']);
        $this->app->instance('env', 'local');
        $this->getJson('/up')->assertOk()->assertExactJson(['status' => 'ok']);
    }
}
