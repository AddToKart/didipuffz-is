param(
    [ValidateSet('Up', 'Stop', 'Test')]
    [string] $Action = 'Up'
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $projectRoot '.docker-local'
$localSupabase = Join-Path $localRoot 'supabase'
$network = 'didipuffz-kiri-local'
$previousDockerHost = $env:DOCKER_HOST
$previousDockerApiVersion = $env:DOCKER_API_VERSION
$previousPublishableKey = $env:DIDIPUFFZ_LOCAL_PUBLISHABLE_KEY
$previousServiceKey = $env:DIDIPUFFZ_LOCAL_TEST_SERVICE_KEY
$cli = @('--yes', 'supabase@3.8.0', '--workdir', $localRoot)

Push-Location -LiteralPath $projectRoot
try {
    $endpoint = docker context inspect kiri --format '{{.Endpoints.docker.Host}}'
    if ($LASTEXITCODE -ne 0 -or -not $endpoint) {
        throw 'Start Kiri and check that the kiri Docker context exists.'
    }

    if ($Action -eq 'Up') {
        $localMigrations = Join-Path $localSupabase 'migrations'
        New-Item -ItemType Directory -Force -Path $localMigrations | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'supabase.config.jsonc') -Destination (Join-Path $localSupabase 'config.jsonc') -Force
        Get-ChildItem -LiteralPath (Join-Path $projectRoot 'supabase/migrations') -Filter '*.sql' -File |
            Copy-Item -Destination $localMigrations -Force
    } elseif (-not (Test-Path -LiteralPath (Join-Path $localSupabase 'config.jsonc'))) {
        Write-Host 'The local Docker stack has not been initialized.'
        return
    }

    $env:DOCKER_HOST = $endpoint
    # Kiri 0.3.x on Windows exposes Docker API 1.48.
    $env:DOCKER_API_VERSION = '1.48'
    if ($Action -eq 'Stop') {
        docker --context kiri compose down
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop the app container.' }
        npx @cli stop
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop local Supabase.' }
        return
    }

    # The Supabase CLI leaves HostIp unset. Kiri uses this network's
    # loopback binding for the database, gateway and Studio ports.
    $networks = docker --context kiri network ls --filter "name=$network" --format '{{.Name}}'
    if ($LASTEXITCODE -ne 0) { throw 'Could not list Kiri networks.' }
    if ($network -notin $networks) {
        docker --context kiri network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 $network | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the local Kiri network.' }
    }
    $options = docker --context kiri network inspect --format '{{json .Options}}' $network
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the local Kiri network.' }
    $bindIp = ($options | ConvertFrom-Json).'com.docker.network.bridge.host_binding_ipv4'
    if ($bindIp -ne '127.0.0.1') { throw 'The Kiri network must bind local service ports to 127.0.0.1.' }

    # Keep credentials from the status panel out of terminal output.
    if ($Action -eq 'Up') {
        npx @cli start --network-id $network -x realtime,storage-api,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor |
            Where-Object { $_ -notmatch '(?i)postgresql:|secret|publishable|service.role|access key|eyJ' }
        if ($LASTEXITCODE -ne 0) { throw 'Local Supabase did not start.' }
    }
    foreach ($service in @('db', 'kong', 'studio')) {
        $ports = docker --context kiri inspect --format '{{json .NetworkSettings.Ports}}' "supabase_${service}_didipuffz-kiri"
        if ($LASTEXITCODE -ne 0) { throw "Could not check the local $service ports." }
        $bindings = ($ports | ConvertFrom-Json).PSObject.Properties.Value | Where-Object { $_ }
        if (-not $bindings -or ($bindings | Where-Object { $_.HostIp -ne '127.0.0.1' })) {
            throw "The local $service ports are outside the loopback network. Run npm run docker:stop, then npm run docker:up."
        }
    }
    if ($Action -eq 'Up') {
        npx @cli migration up
        if ($LASTEXITCODE -ne 0) { throw 'Could not apply local database migrations.' }
    }

    $status = npx @cli status -o env
    if ($LASTEXITCODE -ne 0) { throw 'Could not read local Supabase status.' }
    $localPublicKey = $null
    foreach ($entry in $status) {
        if ($entry -match '^PUBLISHABLE_KEY="?(sb_publishable_[A-Za-z0-9_-]+)"?$') {
            $localPublicKey = $Matches[1]
            break
        }
    }
    if (-not $localPublicKey) {
        $anonKey = $status | Where-Object { $_ -match '^ANON_KEY=' } | Select-Object -First 1
        if (-not $anonKey) { throw 'Local Supabase did not return a public API key.' }
        $localPublicKey = ($anonKey -replace '^ANON_KEY=', '').Trim('"')
    }
    $env:DIDIPUFFZ_LOCAL_PUBLISHABLE_KEY = $localPublicKey
    if ($Action -eq 'Test') {
        $serviceKey = $status | Where-Object { $_ -match '^SERVICE_ROLE_KEY=' } | Select-Object -First 1
        if (-not $serviceKey) { throw 'Local Supabase did not return its test cleanup key.' }
        $env:DIDIPUFFZ_LOCAL_TEST_SERVICE_KEY = ($serviceKey -replace '^SERVICE_ROLE_KEY=', '').Trim('"')
        node --test tests/kiri.integration.ts
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        return
    }

    $env:DOCKER_HOST = $previousDockerHost
    $env:DOCKER_API_VERSION = $previousDockerApiVersion
    docker --context kiri compose up --build --detach --wait
    if ($LASTEXITCODE -ne 0) { throw 'The app container did not become ready.' }
    Write-Host 'Didipuffz: http://127.0.0.1:8080/'
    Write-Host 'Supabase Studio: http://127.0.0.1:54323/'
} finally {
    $env:DOCKER_HOST = $previousDockerHost
    $env:DOCKER_API_VERSION = $previousDockerApiVersion
    $env:DIDIPUFFZ_LOCAL_PUBLISHABLE_KEY = $previousPublishableKey
    $env:DIDIPUFFZ_LOCAL_TEST_SERVICE_KEY = $previousServiceKey
    Pop-Location
}
