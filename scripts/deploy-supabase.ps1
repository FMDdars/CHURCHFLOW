$ErrorActionPreference = "Stop"

# ChurchFlow Pro Supabase deployment helper.
# Run this from the repository root in PowerShell as an authorised project administrator.
$ProjectRef = "owbmfwnkkcrkeaxetktc"
$Functions = @(
  "get-pro-prices",
  "create-flutterwave-checkout",
  "flutterwave-webhook",
  "flutterwave-refund-webhook",
  "activate-device",
  "validate-device",
  "deactivate-device",
  "request-download",
  "cloud-backup",
  "team-accounts",
  "team-media",
  "team-services",
  "remote-control",
  "account-presence",
  "churchflow-admin",
  "support-intake",
  "gmail-oauth-start",
  "gmail-oauth-callback",
  "gmail-send"
)

function Invoke-Supabase {
  & npx --yes supabase@latest @args
  if ($LASTEXITCODE -ne 0) {
    throw "Supabase CLI command failed: supabase $($args -join ' ')"
  }
}

Write-Host "ChurchFlow backend deployment for project $ProjectRef" -ForegroundColor Cyan
Write-Host "This will apply pending database migrations and deploy nineteen Edge Functions."
Write-Host "It does NOT configure provider secrets or enable paid plans."
Write-Host ""
$Confirmation = Read-Host "Type DEPLOY to confirm production database and Edge Function changes"
if ($Confirmation -cne "DEPLOY") {
  Write-Host "Deployment cancelled. No production changes were made." -ForegroundColor Yellow
  exit 0
}

Invoke-Supabase projects list
Invoke-Supabase link --project-ref $ProjectRef
Invoke-Supabase db push

foreach ($FunctionName in $Functions) {
  Write-Host "Deploying $FunctionName ..." -ForegroundColor Cyan
  Invoke-Supabase functions deploy $FunctionName --yes
}

Write-Host ""
Write-Host "Database migrations and Edge Functions deployed." -ForegroundColor Green
Write-Host "Next: configure required project secrets before testing account features."
