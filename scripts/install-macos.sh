#!/bin/sh
set -eu

project_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
version=$(awk -F '"' '/"version"[[:space:]]*:/ {print $4; exit}' "$project_root/plugin/manifest.json")
if [ -z "$version" ]; then
  printf '插件清单缺少版本号。\n' >&2
  exit 1
fi
package_name="PS-Edit-Assistant-$version.ccx"
package_path="$project_root/dist/$package_name"
checksums_path="$project_root/dist/SHA256SUMS"

if [ ! -f "$package_path" ]; then
  printf '找不到 CCX 包：%s\n' "$package_path" >&2
  exit 1
fi
expected=$(awk -v name="$package_name" '$2 == name {print $1; exit}' "$checksums_path")
if [ -z "$expected" ]; then
  printf 'SHA256SUMS 中没有 %s 的校验值。\n' "$package_name" >&2
  exit 1
fi
actual=$(shasum -a 256 "$package_path" | awk '{ print $1 }')
if [ "$actual" != "$expected" ]; then
  printf 'CCX 的 SHA-256 与发布清单不符，已停止安装。\n' >&2
  exit 1
fi
printf 'SHA-256 已核对：%s\n' "$actual"
if [ "${1:-}" = '--verify-only' ]; then
  exit 0
fi

installer='/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/UnifiedPluginInstallerAgent'
if [ ! -x "$installer" ]; then
  printf '找不到 Adobe UPIA。请先安装或修复 Adobe Creative Cloud 桌面应用。\n' >&2
  exit 1
fi
"$installer" --install "$package_path"
printf '安装命令已成功。保存 Photoshop 文档后重启 Photoshop，再在“增效工具”中打开 PS编辑助手。\n'
