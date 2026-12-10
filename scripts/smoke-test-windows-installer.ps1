param(
  [Parameter(Mandatory = $true)]
  [string]$InstallerPath,
  [Parameter(Mandatory = $true)]
  [string]$InstallDirectory
)

$ErrorActionPreference = "Stop"
$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
$target = [System.IO.Path]::GetFullPath($InstallDirectory)
$exe = Join-Path $target "ChurchFlow.exe"

function Invoke-Installer {
  Write-Host "Running installer silently into $target"
  $process = Start-Process -FilePath $installer -ArgumentList @("/S", "/D=$target") -Wait -PassThru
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

# First pass verifies a clean, unattended installation.
Invoke-Installer
Test-AppLaunch

# Second pass verifies the installer can be safely re-applied over the
# existing installation without losing the executable or startup capability.
Invoke-Installer
Test-AppLaunch

"Windows installer clean-install and same-version reinstall smoke tests passed." |
  Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
