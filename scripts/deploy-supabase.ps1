$ErrorActionPreference = "Stop"

# ChurchFlow Pro Supabase deployment helper.
# Run this from the ChurchFlow repository root in PowerShell.
$ProjectRef = "owbmfwnkkcrkeaxetktc"
$Functions = @(
  "get-pro-prices",
  "create-checkout",
  "create-flutterwave-checkout",
  "paystack-webhook",
  "flutterwave-webhook",
  "activate-device",
  "validate-device",
  "deactivate-device",
  "request-download"
)

function Invoke-Supabase {
  & npx --yes supabase@latest @args
  if ($LASTEXITCODE -ne 0) {
    throw "Supabase CLI command failed: supabase $($args -join ' ')"
  }
}

Write-Host "ChurchFlow Pro deployment for project $ProjectRef" -ForegroundColor Cyan
Write-Host "This will apply pending database migrations and deploy the nine Edge Functions."
Write-Host "It does NOT configure payment secrets or enable paid plans."
Write-Host ""

Invoke-Supabase projects list
Invoke-Supabase link --project-ref $ProjectRef
Invoke-Supabase db push

foreach ($FunctionName in $Functions) {
  Write-Host "Deploying $FunctionName ..." -ForegroundColor Cyan
  Invoke-Supabase functions deploy $FunctionName
}

Write-Host ""
Write-Host "Database migrations and Edge Functions deployed." -ForegroundColor Green
Write-Host "Next: configure the required secrets in Supabase Dashboard before testing checkout."
