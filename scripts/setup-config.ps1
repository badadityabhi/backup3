$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$examplePath = Join-Path $projectRoot "public\firebase-config.example.json"
$outputPath = Join-Path $projectRoot "public\firebase-config.json"

if (-not (Test-Path $examplePath)) {
  throw "firebase-config.example.json was not found."
}

$config = Get-Content $examplePath -Raw | ConvertFrom-Json
$config.apiKey = Read-Host "Firebase web API key"
$config.authDomain = Read-Host "Firebase auth domain"
$config.projectId = Read-Host "Firebase project ID"
$config.storageBucket = Read-Host "Storage bucket (optional)"
$config.messagingSenderId = Read-Host "Messaging sender ID"
$config.appId = Read-Host "Firebase app ID"

$config | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $outputPath -Encoding UTF8
Write-Host "Wrote $outputPath"
