param([string]$Version = "1.1.0")
$ErrorActionPreference = "Stop"
if ($Version -notmatch '^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$') { throw "Invalid release version" }
$Root = $PSScriptRoot
# npm's lockfile uses an empty string as the root package key. Node parses that
# correctly on both Windows PowerShell 5.1 and PowerShell 7.
$PackageVersion = & node -p "require(process.argv[1]).version" (Join-Path $Root "package.json")
if ($LASTEXITCODE -ne 0) { throw "Unable to read package.json" }
$LockVersion = & node -p "require(process.argv[1]).version" (Join-Path $Root "package-lock.json")
if ($LASTEXITCODE -ne 0) { throw "Unable to read package-lock.json" }
$LockRootVersion = & node -p "require(process.argv[1]).packages[''].version" (Join-Path $Root "package-lock.json")
if ($LASTEXITCODE -ne 0) { throw "Unable to read root package in package-lock.json" }
if ($PackageVersion -ne $Version -or $LockVersion -ne $Version -or $LockRootVersion -ne $Version) { throw "Version mismatch" }
$Dist = Join-Path $Root "dist"
$Name = "breeze-cid-proxy-$Version"
$ReleaseDir = Join-Path $Dist $Name
$ZipPath = Join-Path $Dist "$Name.zip"
if (Test-Path $ReleaseDir) { throw "Release directory already exists; choose a clean output location" }
if (Test-Path $ZipPath) { throw "Release ZIP already exists; do not overwrite" }
New-Item -ItemType Directory -Path $ReleaseDir | Out-Null
$Files = @('app.js','package.json','package-lock.json','ecosystem.config.js','.env.example','README.md','CHANGELOG.md')
foreach ($File in $Files) { Copy-Item -LiteralPath (Join-Path $Root $File) -Destination $ReleaseDir }
New-Item -ItemType Directory -Path (Join-Path $ReleaseDir 'lib') | Out-Null
foreach ($File in @('cache.js','snapshotStore.js','config.js','breezeClient.js','logger.js','refreshService.js')) {
    Copy-Item -LiteralPath (Join-Path $Root "lib/$File") -Destination (Join-Path $ReleaseDir 'lib')
}
# ZipFile includes dotfiles consistently and doesn't require wildcard expansion.
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($ReleaseDir, $ZipPath)
$Sha = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
"$Sha  $Name.zip" | Set-Content -LiteralPath "$ZipPath.sha256" -Encoding ascii
Write-Host "Release: $ZipPath"
