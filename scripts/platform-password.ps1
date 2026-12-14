# Run from the project checkout. Password is never passed as a command argument.
$ErrorActionPreference = 'Stop'
$secret = Read-Host 'New platform sign-in password (12–256 characters)' -AsSecureString
if ($secret.Length -lt 12 -or $secret.Length -gt 256) { throw 'Choose a password of 12–256 characters.' }
Push-Location (Join-Path $PSScriptRoot '../apps/api')
$originalEncoding = $OutputEncoding
try {
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  $credential = [System.Net.NetworkCredential]::new('', $secret)
  $credential.Password | node --require tsx/cjs -e 'const s=require("node:fs").readFileSync(0,"utf8").replace(/\r?\n$/,"");console.log("PLATFORM_PASSWORD_HASH="+require("./src/common/crypto/password.ts").hashPassword(s))'
  if ($LASTEXITCODE) { throw 'Hash generation failed.' }
} finally {
  $OutputEncoding = $originalEncoding
  $credential = $null
  $secret.Dispose()
  Pop-Location
}
