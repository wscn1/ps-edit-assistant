param(
  [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$packagePath = Join-Path $projectRoot 'dist\PS-Edit-Assistant-0.6.1.ccx'
$checksumsPath = Join-Path $projectRoot 'dist\SHA256SUMS'

if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
  throw "找不到 CCX 包：$packagePath"
}
$expected = ((Get-Content -LiteralPath $checksumsPath -TotalCount 1) -split '\s+')[0].ToLowerInvariant()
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

& $installer /install $packagePath
if ($LASTEXITCODE -ne 0) { throw "Adobe UPIA 安装失败，退出码：$LASTEXITCODE" }
Write-Host '安装命令已成功。保存 Photoshop 文档后重启 Photoshop，再在“增效工具”中打开 PS编辑助手。'
