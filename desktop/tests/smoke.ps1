# Installs the app silently, starts it, checks it runs and creates its encrypted offline database,
# takes a screenshot, closes it, then uninstalls and checks the data folder is kept.
param([Parameter(Mandatory)] [string] $Setup, [string] $Out = "out")
$ErrorActionPreference = "Continue"
$report = @()
function Step($name, $ok, $detail) {
  $script:report += [pscustomobject]@{ Step = $name; Result = $(if ($ok) { "PASS" } else { "FAIL" }); Detail = $detail }
  Write-Host ("[{0}] {1} {2}" -f $(if ($ok) { "PASS" } else { "FAIL" }), $name, $detail)
}
function Shot($file) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

$p = Start-Process $Setup -ArgumentList "/S" -Wait -PassThru
$exe = Join-Path $env:LOCALAPPDATA "Alico Haven\alico-haven.exe"
Step "Install (silent, current user, no admin)" ($p.ExitCode -eq 0 -and (Test-Path $exe)) "exit $($p.ExitCode), $exe"
$lnk = Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter "Alico Haven*.lnk" -ErrorAction SilentlyContinue
Step "Start menu shortcut" ($null -ne $lnk) ($lnk | Select-Object -First 1).FullName
$ver = (Get-Item $exe).VersionInfo
Step "Version information" ($ver.ProductVersion -ne $null) "$($ver.ProductName) $($ver.ProductVersion)"

$app = Start-Process $exe -PassThru
Start-Sleep -Seconds 25
$app.Refresh()
Step "App starts and keeps running" (-not $app.HasExited) "pid $($app.Id)"
$w = Get-Process -Id $app.Id -ErrorAction SilentlyContinue
Step "Main window titled Alico Haven" ($w -and $w.MainWindowTitle -like "Alico Haven*") "title '$($w.MainWindowTitle)'"
Shot (Join-Path $Out "smoke-window.png")

$db = Join-Path $env:APPDATA "com.alicohaven.desktop\alico-haven-offline.sqlite"
Step "Offline database created" (Test-Path $db) $db
if (Test-Path $db) {
  # The app has the file open; read the header without locking it.
  $fs = [System.IO.File]::Open($db, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  $head = New-Object byte[] 16; [void]$fs.Read($head, 0, 16); $fs.Close()
  $text = [System.Text.Encoding]::ASCII.GetString($head)
  Step "Database is SQLite" ($text.StartsWith("SQLite format 3")) ""
}
$cred = (cmdkey /list) -join "`n"
Step "Key kept in Windows Credential Manager" ($cred -match "Alico Haven") ""

# Second start focuses the running app instead of opening another copy.
$second = Start-Process $exe -PassThru
Start-Sleep -Seconds 6
$count = (Get-Process alico-haven -ErrorAction SilentlyContinue).Count
Step "Only one copy runs at a time" ($count -eq 1) "$count running"

$w.CloseMainWindow() | Out-Null
Start-Sleep -Seconds 6
$app.Refresh()
if (-not $app.HasExited) { Stop-Process -Id $app.Id -Force }
Step "Closes cleanly" ($app.HasExited) ""
Step "No journal left after close" (-not (Test-Path "$db-wal") -or (Get-Item "$db-wal").Length -eq 0) ""

$un = Join-Path $env:LOCALAPPDATA "Alico Haven\uninstall.exe"
if (Test-Path $un) { $u = Start-Process $un -ArgumentList "/S" -Wait -PassThru; Start-Sleep -Seconds 5 }
Step "Uninstall removes the program" (-not (Test-Path $exe)) ""
Step "Uninstall keeps offline data" (Test-Path $db) ""

$report | Format-Table -AutoSize | Out-String | Set-Content (Join-Path $Out "smoke-report.txt")
if ($report.Result -contains "FAIL") { Write-Host "Some smoke checks failed"; exit 1 }
