param(
  [Parameter(Mandatory = $true)]
  [string]$InstallerPath,
  [Parameter(Mandatory = $true)]
  [string]$InstallDirectory,
  [string]$PreviousInstallerPath
)

$ErrorActionPreference = "Stop"
$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
$previousInstaller = if ([string]::IsNullOrWhiteSpace($PreviousInstallerPath)) { $null } else { (Resolve-Path -LiteralPath $PreviousInstallerPath).Path }
$target = [System.IO.Path]::GetFullPath($InstallDirectory)
$exe = Join-Path $target "ChurchFlow.exe"

function Invoke-Installer([string]$PackagePath) {
  Write-Host "Running installer silently: $PackagePath"
  $process = Start-Process -FilePath $PackagePath -ArgumentList @("/S", "/D=$target") -Wait -PassThru
  if ($process.ExitCode -ne 0) {
    throw "ChurchFlow installer exited with code $($process.ExitCode)."
  }
  if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "ChurchFlow.exe was not created at the expected install path: $exe"
  }
}

function Test-AppLaunch {
  Write-Host "Launching installed ChurchFlow executable"
  $app = Start-Process -FilePath $exe -ArgumentList @("--disable-gpu", "--no-sandbox") -PassThru
  try {
    Start-Sleep -Seconds 10
    $app.Refresh()
    if ($app.HasExited) {
      throw "ChurchFlow exited during the startup smoke test (exit code $($app.ExitCode))."
    }
    Write-Host "ChurchFlow remained running for the startup smoke-test window."
  }
  finally {
    $app.Refresh()
    if (-not $app.HasExited) {
      Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
      Wait-Process -Id $app.Id -Timeout 10 -ErrorAction SilentlyContinue
    }
  }
}

if (Test-Path -LiteralPath $target) {
  Remove-Item -LiteralPath $target -Recurse -Force
}
New-Item -ItemType Directory -Path $target -Force | Out-Null

if ($previousInstaller) {
  # Install and launch the last published release, then upgrade it in place.
  Invoke-Installer $previousInstaller
  Test-AppLaunch
  Invoke-Installer $installer
  Test-AppLaunch
  "Windows installer clean-install and previous-release upgrade smoke tests passed." |
    Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
} else {
  # Fallback path retains clean-install and same-version reinstall coverage.
  Invoke-Installer $installer
  Test-AppLaunch
  Invoke-Installer $installer
  Test-AppLaunch
  "Windows installer clean-install and same-version reinstall smoke tests passed." |
    Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
}
