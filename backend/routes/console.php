<?php

use App\Accounts\AccountInvitations;
use App\Accounts\AccountRegistration;
use App\DocumentStorage\IncompleteUploads;
use App\DocumentStorage\LegacyAssignment;
use App\DocumentStorage\StorageDatabase;
use App\DocumentStorage\StorageFailure;
use App\Http\Controllers\AccountController;
use App\Models\User;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use MongoDB\Driver\Exception\BulkWriteException;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('production:prepare', function (StorageDatabase $storage) {
    $url = config('app.url');
    $host = parse_url($url, PHP_URL_HOST);
    $key = config('app.key');
    $decodedKey = is_string($key) && str_starts_with($key, 'base64:')
        ? base64_decode(substr($key, 7), true) : false;
    if (! app()->isProduction() || config('app.debug')
        || ! $host || ! filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
        || ! str_contains($host, '.') || filter_var($host, FILTER_VALIDATE_IP)
        || ! in_array($url, ['https://'.$host, 'https://'.$host.'/'], true)
        || strlen($decodedKey ?: '') !== 32
        || config('cache.default') !== 'mongodb'
        || config('session.driver') !== 'array' || ! config('session.secure')
        || config('document_auth.token_minutes') < 1 || config('document_auth.token_minutes') > 480
        || (config('document_ai.enabled') && (config('document_ai.provider') !== 'openai'
            || ! config('document_ai.key') || ! config('document_ai.model')))) {
        $this->error('Invalid production variables. See README.railway.md.');

        return 1;
    }

    return $this->call('document-storage:check', ['--indexes' => true]);
})->purpose('Validate the production configuration and initialize MongoDB indexes');

Artisan::command('account:create-tester {email} {firstName} {lastName}', function (AccountRegistration $registration) {
    if (! app()->isProduction() || ! $this->input->isInteractive()) {
        $this->error('Run interactively on the production pilot backend.');

        return 1;
    }
    $validator = Validator::make([
        'email' => AccountController::normalizeEmail($this->argument('email')),
        'firstName' => trim($this->argument('firstName')),
        'lastName' => trim($this->argument('lastName')),
        'password' => $this->secret('Temporary tester password', false),
        'password_confirmation' => $this->secret('Confirm tester password', false),
    ], AccountRegistration::rules());
    if ($validator->fails()) {
        foreach ($validator->errors()->all() as $error) {
            $this->error($error);
        }

        return 1;
    }
    try {
        $registration->create($validator->validated());
    } catch (BulkWriteException $error) {
        if ($error->getCode() !== 11000) {
            throw $error;
        }
        $this->error('An account already exists for this email.');

        return 1;
    }
    $this->info('Tester account created.');

    return 0;
})->purpose('Provision a synthetic pilot account directly');

Artisan::command('account:create-invite {email}', function (AccountInvitations $invitations) {
    $email = AccountController::normalizeEmail($this->argument('email'));
    $validator = Validator::make(['email' => $email], ['email' => AccountRegistration::emailRules()]);
    if ($validator->fails()) {
        $this->error($validator->errors()->first('email'));

        return 1;
    }

    if (User::where('email', $email)->exists()) {
        $this->error('An account already exists for this email.');

        return 1;
    }

    $this->line($invitations->create($email));

    return 0;
})->purpose('Create a single-use Android registration code for a work email, valid for seven days');

Artisan::command('account:revoke-tester {email} {--disable : Also disable future sign-ins}', function () {
    if (! app()->isProduction()) {
        $this->error('Run on the production pilot backend.');

        return 1;
    }
    $changes = ['sessionVersion' => Str::random(40)];
    if ($this->option('disable')) {
        $changes['isActive'] = false;
    }
    if (User::where('email', AccountController::normalizeEmail($this->argument('email')))->update($changes) !== 1) {
        $this->error('Tester account not found.');

        return 1;
    }
    $this->info('Tester sessions revoked.');

    return 0;
})->purpose('Invalidate all sessions for a pilot account');

Artisan::command('document-storage:check {--indexes : Create storage indexes}', function (StorageDatabase $storage) {
    try {
        $storage->database()->command(['ping' => 1])->toArray();
        if ($this->option('indexes')) {
            $storage->indexes();
        }
    } catch (Throwable $error) {
        $this->error($error instanceof StorageFailure ? $error->errorCode : 'storage_unavailable');

        return 1;
    }
    $this->info('mongodb: connected');

    return 0;
})->purpose('Verify the MongoDB connection for document storage');

Artisan::command('document-storage:inspect-uploads
    {--include-unlinked : Include uploaded images that have no page references}
    {--owner= : Filter by account ID}
    {--apply : Remove candidates with the API stopped}', function (IncompleteUploads $uploads) {
    try {
        $apply = $this->option('apply');
        if ($apply && (! app()->isDownForMaintenance() || ! $this->option('owner'))) {
            $this->error('Specify --owner and stop all upload workers in maintenance mode before cleanup.');

            return 1;
        }
        $count = $uploads->inspect($apply, $this->option('include-unlinked'), $this->option('owner'));
        $this->info(($apply ? 'Removed: ' : 'Candidates: ').$count);

        return 0;
    } catch (Throwable $error) {
        $this->error($error instanceof StorageFailure ? $error->errorCode : 'storage_unavailable');

        return 1;
    }
})->purpose('Inspect interrupted and unpublished GridFS uploads older than one day');

Artisan::command('document-storage:assign-legacy {email} {--dry-run} {--apply}', function (LegacyAssignment $assignment) {
    $apply = $this->option('apply');
    if (($apply && $this->option('dry-run')) || ($apply && ! app()->isDownForMaintenance())) {
        $this->error('Choose dry-run or apply. Apply requires maintenance mode and all API workers stopped.');

        return 1;
    }
    try {
        $counts = $assignment->run(AccountController::normalizeEmail($this->argument('email')), $apply);
        $this->info($apply ? 'Piešķirtie ieraksti' : 'Dry-run: piešķiramie ieraksti');
        $this->table(['Kolekcija', 'Skaits'], array_map(null, array_keys($counts), array_values($counts)));

        return 0;
    } catch (Throwable $error) {
        $this->error($error instanceof StorageFailure ? $error->errorCode : 'legacy_assignment_failed');

        return 1;
    }
})->purpose('Assign quarantined legacy records and GridFS references to one explicitly selected account');
