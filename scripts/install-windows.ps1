param(
  [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $projectRoot 'plugin\manifest.json') -Raw | ConvertFrom-Json
$packageName = "PS-Edit-Assistant-$($manifest.version).ccx"
$packagePath = Join-Path $projectRoot (Join-Path 'dist' $packageName)
$checksumsPath = Join-Path $projectRoot 'dist\SHA256SUMS'

if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
  throw "找不到 CCX 包：$packagePath"
}
$entry = Get-Content -LiteralPath $checksumsPath | Where-Object { $_ -match ('\s+' + [regex]::Escape($packageName) + '$') } | Select-Object -First 1
if (-not $entry) { throw "SHA256SUMS 中没有 $packageName 的校验值。" }
$expected = ($entry -split '\s+')[0].ToLowerInvariant()
$actual = (Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $expected) { throw 'CCX 的 SHA-256 与发布清单不符，已停止安装。' }
Write-Host "SHA-256 已核对：$actual"
if ($VerifyOnly) { return }

$candidates = @(
  (Join-Path $env:ProgramFiles 'Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe')
)
if (${env:ProgramFiles(x86)}) {
  $candidates += Join-Path ${env:ProgramFiles(x86)} 'Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe'
}
$installer = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $installer) { throw '找不到 Adobe UPIA。请先安装或修复 Adobe Creative Cloud 桌面应用。' }

$installOutput = @(& $installer /install $packagePath 2>&1)
$installOutput | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -ne 0 -or -not ($installOutput -match 'Installation Successful')) {
  throw "Adobe UPIA 未确认安装成功，退出码：$LASTEXITCODE"
}
Write-Host '安装命令已成功。保存 Photoshop 文档后重启 Photoshop，再在“增效工具”中打开 PS编辑助手。'
