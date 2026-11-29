param(
  [Parameter(Mandatory)][int]$Version,
  [Parameter(Mandatory)][string]$Origin,
  [Parameter(Mandatory)][string]$Gradle,
  [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$private = Join-Path $env:LOCALAPPDATA 'SpareKeyPrivate'
$env:SPAREKEY_KEYSTORE = Join-Path $private 'sparekey-release.jks'
$protected = Get-Content (Join-Path $private 'android-signing.dpapi') | ConvertTo-SecureString
$env:SPAREKEY_SIGN_PASSWORD = [Net.NetworkCredential]::new('', $protected).Password
try {
  & $Gradle -p "$project/android" assembleRelease "-PsparekeyVersion=$Version" "-PsparekeyOrigin=$Origin"
  if ($LASTEXITCODE) { throw 'Android build failed' }
  $apk = Join-Path $project 'android/build/outputs/apk/release/SpareKeyAndroid-release.apk'
  $buildTools = Get-ChildItem "$env:ANDROID_HOME/build-tools" -Directory | Sort-Object Name -Descending | Select-Object -First 1
  $cert = & "$($buildTools.FullName)/apksigner.bat" verify --print-certs $apk
  if ($LASTEXITCODE) { throw 'APK signature verification failed' }
  $fingerprint = [regex]::Match(($cert -join "`n"), 'certificate SHA-256 digest: ([0-9a-fA-F]{64})').Groups[1].Value
  if (!$fingerprint) { throw 'Missing signing fingerprint' }
  $identity = ($fingerprint.ToUpper() -replace '(..)(?!$)', '$1:')
  $links = @(@{relation=@('delegate_permission/common.handle_all_urls');target=@{namespace='android_app';package_name='app.sparekey.ops';sha256_cert_fingerprints=@($identity)}})
  if ($OutputDirectory) {
    New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
    $destination = Join-Path $OutputDirectory "SpareKey-1.0.$Version.apk"
    Copy-Item -LiteralPath $apk -Destination $destination -Force
    Write-Output $destination
    return
  }
  $assets = Join-Path $project public
  New-Item -ItemType Directory -Force "$assets/android","$assets/.well-known" | Out-Null
  Copy-Item $apk "$assets/android/sparekey.apk" -Force
  ConvertTo-Json -InputObject $links -Depth 6 | Set-Content "$assets/.well-known/assetlinks.json"
  @{versionCode=$Version;sha256=(Get-FileHash $apk).Hash.ToLower()} | ConvertTo-Json | Set-Content "$assets/android/latest.json"
} finally { Remove-Item Env:SPAREKEY_SIGN_PASSWORD }
