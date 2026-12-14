#requires -Version 5.1
<#
収集用PCから、決まった時刻に GitHub Actions の収集を「今すぐ実行」で起動する。

なぜ: GitHub の予約実行(schedule)は指定時刻から8〜16時間遅れることがある
(2026-12 の実測。10時の枠が夜中や翌日に動き、月曜は22時を過ぎても1回も動かなかった)。
手動実行(workflow_dispatch)はすぐ動くので、時刻はこのPCが見る。

動き:
- タスク スケジューラ(NaramaniaDispatchWorkflows)から15分ごとに起動される
- 下の表の枠の時刻を過ぎていて、まだ今日その枠を送っていなければ送る
- PCがスリープ・電源オフで遅れたときは、枠の時刻から3時間までは送る(それより後は諦め、
  GitHub の予約の回に任せる。予約の回は、直近8時間にこの手動実行があれば何もせず終わる)
- 同じ収集がいま動いている・順番待ちなら送らない(取り消し合いを防ぐ)
- skipIfDoneToday の枠は、今日すでに成功していれば送らない(県の収集の再挑戦用の枠)

送った記録: %LOCALAPPDATA%\naramania\dispatch_state.json
ログ: %LOCALAPPDATA%\naramania\dispatch.log
#>

# 'Stop' にしない。PowerShell 5.1 では gh が標準エラーに書く案内(「✓ Created workflow_dispatch event」)が
# 例外になり、実行を送ったあと記録を残す前にスクリプトが止まる(2026-12-15 6:35 に実例。
# 記録が無いので15分ごとに送り直しかけた)。終了コードで成否を見る。
$ErrorActionPreference = 'Continue'
$Repo = 'jonsonpanson114/naramania'
$GraceMinutes = 180

# 曜日: 1=月 … 5=金。時刻は日本時間(このPCの時計)
$Slots = @(
    @{ Workflow = 'nara_prefecture_scrape.yml'; Time = '06:00'; Days = 1..5; SkipIfDoneToday = $false }
    @{ Workflow = 'nara_prefecture_scrape.yml'; Time = '08:00'; Days = 1..5; SkipIfDoneToday = $true }
    @{ Workflow = 'nara_prefecture_scrape.yml'; Time = '22:00'; Days = 1..5; SkipIfDoneToday = $true }
    @{ Workflow = 'daily_scrape.yml';           Time = '10:00'; Days = 1..5; SkipIfDoneToday = $false }
    @{ Workflow = 'daily_scrape.yml';           Time = '15:00'; Days = 1..5; SkipIfDoneToday = $false }
    @{ Workflow = 'live_source_audit.yml';      Time = '10:40'; Days = 1..5; SkipIfDoneToday = $false }
    @{ Workflow = 'live_source_audit.yml';      Time = '13:40'; Days = 1..5; SkipIfDoneToday = $false }
    @{ Workflow = 'live_source_audit.yml';      Time = '15:40'; Days = 1..5; SkipIfDoneToday = $false }
)

$Dir = Join-Path $env:LOCALAPPDATA 'naramania'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$StateFile = Join-Path $Dir 'dispatch_state.json'
$LogFile = Join-Path $Dir 'dispatch.log'

function Write-DispatchLog([string]$Message) {
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
    Write-Output $line
}

# 日付キーはローカル日付で作る(toISOString 相当の UTC は使わない)
$Now = Get-Date
$Today = $Now.ToString('yyyy-MM-dd')
$TodayStartUtc = $Now.Date.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')

$Sent = @{}
if (Test-Path $StateFile) {
    try {
        $raw = Get-Content $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($p in $raw.PSObject.Properties) { $Sent[$p.Name] = $p.Value }
    } catch { $Sent = @{} }
}
# 3日より前の記録は捨てる
foreach ($k in @($Sent.Keys)) { if ($k.Substring(0, 10) -lt $Now.AddDays(-3).ToString('yyyy-MM-dd')) { $Sent.Remove($k) } }

$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { Write-DispatchLog 'gh が見つかりません。送れませんでした'; exit 1 }

function Get-Runs([string]$Workflow, [string]$Since) {
    $json = & $gh run list -R $Repo --workflow $Workflow --created ">=$Since" --limit 30 --json status,conclusion,event 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $json) { return $null }
    return @($json | ConvertFrom-Json)
}

$dow = [int]$Now.DayOfWeek
foreach ($slot in $Slots) {
    if ($slot.Days -notcontains $dow) { continue }
    $at = [datetime]::ParseExact("$Today $($slot.Time)", 'yyyy-MM-dd HH:mm', $null)
    if ($Now -lt $at -or $Now -gt $at.AddMinutes($GraceMinutes)) { continue }
    $key = "$Today $($slot.Time) $($slot.Workflow)"
    if ($Sent.ContainsKey($key)) { continue }

    $runs = Get-Runs $slot.Workflow $TodayStartUtc
    if ($null -eq $runs) { Write-DispatchLog "$key 実行状況を読めませんでした。次の回でやり直します"; continue }
    if ($runs | Where-Object { $_.status -ne 'completed' }) {
        Write-DispatchLog "$key 同じ収集が実行中・順番待ちなので送りません"
        continue
    }
    if ($slot.SkipIfDoneToday -and ($runs | Where-Object { $_.conclusion -eq 'success' })) {
        Write-DispatchLog "$key 今日はすでに成功しているので送りません"
        $Sent[$key] = 'skipped'
        continue
    }

    $null = & $gh workflow run $slot.Workflow -R $Repo --ref main 2>$null
    if ($LASTEXITCODE -eq 0) {
        $Sent[$key] = 'sent'
        # 送ったらすぐ記録する(このあと何かで止まっても、同じ枠を送り直さない)
        $Sent | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
        Write-DispatchLog "$key 実行を送りました"
    } else {
        Write-DispatchLog "$key 送れませんでした(gh の終了コード $LASTEXITCODE)。次の回でやり直します"
    }
}

$Sent | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
