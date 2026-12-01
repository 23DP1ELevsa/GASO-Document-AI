<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AnonymousAccountTest extends TestCase
{
    public function test_guest_requests_fail_closed_before_database_or_openai(): void
    {
        $headers = ['Origin' => 'http://127.0.0.1:5173', 'X-GASO-Storage' => '1'];
        $this->getJson('/api/auth/me')->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');
        $this->getJson('/api/storage/v1/sessions', $headers)->assertUnauthorized();
        $this->putJson('/api/storage/v1/sessions/example', [], $headers)->assertUnauthorized();
        $this->postJson('/api/storage/v1/assets/check', [], $headers)->assertUnauthorized();
        $this->postJson('/api/document-analysis', [], $headers)->assertUnauthorized();
        Http::assertNothingSent();
    }

    public function test_account_validation_returns_stable_field_codes_before_database_access(): void
    {
        $this->postJson('/api/auth/login', ['email' => 'invalid', 'password' => 'password'])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed')
            ->assertJsonPath('error.fields.email', 'invalid_email');

        $this->postJson('/api/auth/register', [
            'email' => 'anna.testina@gaso.lv', 'firstName' => 'Anna', 'lastName' => 'Testiņa',
            'password' => 'īsa', 'password_confirmation' => 'īsa',
        ])->assertUnprocessable()->assertJsonPath('error.fields.password', 'password_weak');
    }
}
