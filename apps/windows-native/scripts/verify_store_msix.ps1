param(
  [Parameter(Mandatory = $true)][string]$Package,
  [Parameter(Mandatory = $true)][string]$SignTool,
  [Parameter(Mandatory = $true)][string]$ExpectedExecutable,
  [Parameter(Mandatory = $true)][string]$Report
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$name = 'Flixify.Windows.PackageQA'
$subject = 'CN=Flixify Windows Package QA'
if (Get-AppxPackage -Name $name) { throw 'The isolated QA package already exists' }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($Package)
try {
  $reader = [IO.StreamReader]::new($zip.GetEntry('AppxManifest.xml').Open())
  try { [xml]$manifest = $reader.ReadToEnd() } finally { $reader.Dispose() }
  if ($manifest.Package.Identity.Name -cne $name -or $manifest.Package.Identity.Publisher -cne $subject) {
    throw 'Only the isolated QA identity can use the test certificate'
  }
} finally {
  $zip.Dispose()
}

# Trust the short-lived test certificate only inside this disposable Windows runner.
$cert = $null
$installed = $null
$process = $null
try {
  $certificateOptions = @{
    Type = 'CodeSigningCert'
    Subject = $subject
    CertStoreLocation = 'Cert:\CurrentUser\My'
    KeyAlgorithm = 'RSA'
    KeyLength = 2048
    HashAlgorithm = 'SHA256'
    NotAfter = (Get-Date).AddHours(3)
  }
  $cert = New-SelfSignedCertificate @certificateOptions
  $publicCertificate = Join-Path (Split-Path -Parent $Package) 'msix-qa.cer'
  Export-Certificate -Cert $cert -FilePath $publicCertificate | Out-Null
  Import-Certificate -FilePath $publicCertificate -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
  & $SignTool sign /fd SHA256 /sha1 $cert.Thumbprint $Package
  if ($LASTEXITCODE -ne 0) { throw 'MSIX QA signature failed' }
  & $SignTool verify /pa /v $Package
  if ($LASTEXITCODE -ne 0) { throw 'MSIX QA signature verification failed' }

  Add-AppxPackage -Path $Package
  $installed = Get-AppxPackage -Name $name
  if (!$installed -or $installed.Version.ToString() -ne $manifest.Package.Identity.Version) {
    throw 'The expected MSIX package version was not installed'
  }
  $app = Join-Path $installed.InstallLocation 'Flixify Pro.exe'
  $expected = (Get-FileHash -LiteralPath $ExpectedExecutable -Algorithm SHA256).Hash
  if ((Get-FileHash -LiteralPath $app -Algorithm SHA256).Hash -ne $expected) {
    throw 'The installed MSIX application differs from the audited Windows build'
  }

  $appId = $installed.PackageFamilyName + '!' + $manifest.Package.Applications.Application.Id
  Start-Process -FilePath 'explorer.exe' -ArgumentList "shell:AppsFolder\$appId"
  $deadline = [DateTime]::UtcNow.AddSeconds(25)
  do {
    $running = Get-Process -Name 'Flixify Pro' -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -eq $app } | Select-Object -First 1
    if ($running) {
      $process = $running
      if ($process.MainWindowHandle -ne [IntPtr]::Zero) { break }
    }
    Start-Sleep -Milliseconds 250
  } while ([DateTime]::UtcNow -lt $deadline)
  if (!$process -or $process.HasExited -or $process.MainWindowHandle -eq [IntPtr]::Zero) {
    throw 'The installed MSIX did not open the Flixify window'
  }

  @{
    passed = $true
    installedVersion = $installed.Version.ToString()
    executableSha256 = $expected.ToLowerInvariant()
    packageActivation = $appId
    signature = 'isolated QA certificate'
    storePublication = 'pending'
  } | ConvertTo-Json | Set-Content -LiteralPath $Report -Encoding utf8
} finally {
  try {
    if ($process -and !$process.HasExited) {
      if (!$process.CloseMainWindow() -or !$process.WaitForExit(5000)) { $process.Kill() }
    }
    Get-AppxPackage -Name $name | Remove-AppxPackage
  } finally {
    if ($cert) {
      $thumbprint = $cert.Thumbprint
      Remove-Item -LiteralPath "Cert:\LocalMachine\TrustedPeople\$thumbprint" -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath "Cert:\CurrentUser\My\$thumbprint" -DeleteKey -ErrorAction SilentlyContinue
    }
  }
}
