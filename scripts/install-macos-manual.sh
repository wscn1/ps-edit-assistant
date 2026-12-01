#!/bin/sh
# Experimental fallback for Photoshop builds that load unpacked UXP plugins.
set -eu

usage() {
  printf '用法：sh scripts/install-macos-manual.sh [--detect|--verify-only|--install] [--target 已存在的插件父目录]\n' >&2
  exit 2
}

mode=detect
explicit_target=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --detect|--verify-only|--install) mode=${1#--}; shift ;;
    --target) [ "$#" -ge 2 ] || usage; explicit_target=$2; shift 2 ;;
    *) usage ;;
  esac
done

project_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
manifest="$project_root/plugin/manifest.json"
plugin_id=$(awk -F '"' '/"id"[[:space:]]*:/ {print $4; exit}' "$manifest")
version=$(awk -F '"' '/"version"[[:space:]]*:/ {print $4; exit}' "$manifest")
case "$plugin_id" in *[!A-Za-z0-9._-]*|'') printf '插件 ID 无效。\n' >&2; exit 1;; esac
case "$version" in *[!A-Za-z0-9._-]*|'') printf '插件版本无效。\n' >&2; exit 1;; esac
package_name="PS-Edit-Assistant-$version.ccx"
package="$project_root/dist/$package_name"
checksums="$project_root/dist/SHA256SUMS"
[ -f "$package" ] || { printf '找不到 CCX：%s\n' "$package" >&2; exit 1; }
[ -f "$checksums" ] || { printf '找不到 SHA256SUMS。\n' >&2; exit 1; }
expected=$(awk -v name="$package_name" '$2 == name {print $1; exit}' "$checksums")
[ -n "$expected" ] || { printf 'SHA256SUMS 中没有 %s。\n' "$package_name" >&2; exit 1; }
actual=$(shasum -a 256 "$package" | awk '{print $1}')
[ "$actual" = "$expected" ] || { printf 'CCX 校验失败，已停止。\n' >&2; exit 1; }
unzip -tq "$package" >/dev/null || { printf 'CCX ZIP 校验失败，已停止。\n' >&2; exit 1; }
printf 'CCX 已校验：%s\n' "$actual"

home_plugins="$HOME/Library/Application Support/Adobe/UXP/Plugins"
system_plugins='/Library/Application Support/Adobe/UXP/Plugins'
target=
if [ -n "$explicit_target" ]; then
  [ -d "$explicit_target" ] || { printf '指定目录不存在：%s\n' "$explicit_target" >&2; exit 1; }
  target=$(CDPATH= cd -- "$explicit_target" && pwd -P)
else
  existing_count=0
  for candidate in "$home_plugins/External" "$home_plugins"/*/External "$system_plugins/External" "$system_plugins"/*/External; do
    [ -d "$candidate" ] || continue
    [ -L "$candidate" ] && continue
    if [ -f "$candidate/$plugin_id/manifest.json" ]; then
      target=$(CDPATH= cd -- "$candidate" && pwd -P)
      existing_count=$((existing_count + 1))
      printf '发现已有插件：%s\n' "$target/$plugin_id"
    fi
  done
  if [ "$existing_count" -gt 1 ]; then
    printf '找到多个已有安装位置，请用 --target 指定其中一个。\n' >&2
    exit 1
  fi
  if [ "$existing_count" -eq 0 ]; then
    candidate_count=0
    for candidate in "$home_plugins/External" "$home_plugins"/*/External "$system_plugins/External" "$system_plugins"/*/External; do
      [ -d "$candidate" ] || continue
      [ -L "$candidate" ] && continue
      target=$(CDPATH= cd -- "$candidate" && pwd -P)
      candidate_count=$((candidate_count + 1))
      printf '候选 UXP 目录：%s\n' "$target"
    done
    if [ "$candidate_count" -ne 1 ]; then
      printf '无法唯一确定 UXP 插件目录；没有写入任何文件。可用 --target 指定已验证的目录。\n' >&2
      exit 1
    fi
  fi
fi

[ ! -L "$target/$plugin_id" ] || { printf '目标插件目录是符号链接，已停止。\n' >&2; exit 1; }
printf '目标：%s/%s\n' "$target" "$plugin_id"
if [ "$mode" = detect ] || [ "$mode" = verify-only ]; then exit 0; fi
[ "$(uname -s)" = Darwin ] || { printf '目录安装仅可在 macOS 上运行。\n' >&2; exit 1; }
[ -w "$target" ] || { printf '目标目录不可写；请使用有权限的目录或官方安装方式。\n' >&2; exit 1; }

stage=$(mktemp -d "$target/.ps-edit-assistant.XXXXXXXX")
cleanup() { [ -z "${stage:-}" ] || [ ! -d "$stage" ] || rm -rf -- "$stage"; }
trap cleanup 0 1 2 3 15
unzip -q "$package" -d "$stage"
[ -f "$stage/manifest.json" ] || { printf '解压后缺少 manifest.json。\n' >&2; exit 1; }
if [ -n "$(find "$stage" -type l -print | head -n 1)" ]; then
  printf 'CCX 含符号链接，已停止。\n' >&2
  exit 1
fi
unpacked_id=$(awk -F '"' '/"id"[[:space:]]*:/ {print $4; exit}' "$stage/manifest.json")
unpacked_version=$(awk -F '"' '/"version"[[:space:]]*:/ {print $4; exit}' "$stage/manifest.json")
[ "$unpacked_id" = "$plugin_id" ] && [ "$unpacked_version" = "$version" ] || {
  printf 'CCX 清单与源码版本不一致，已停止。\n' >&2; exit 1;
}

destination="$target/$plugin_id"
backup=
if [ -e "$destination" ]; then
  [ -d "$destination" ] || { printf '目标存在但不是目录，已停止。\n' >&2; exit 1; }
  [ -f "$destination/manifest.json" ] || { printf '旧版目录缺少 manifest.json，已停止，避免覆盖其他文件。\n' >&2; exit 1; }
  old_id=$(awk -F '"' '/"id"[[:space:]]*:/ {print $4; exit}' "$destination/manifest.json")
  [ "$old_id" = "$plugin_id" ] || { printf '旧版插件 ID 不同，已停止。\n' >&2; exit 1; }
  backup_root="$(dirname "$target")/.PS-Edit-Assistant-Backups"
  [ -d "$backup_root" ] || mkdir "$backup_root"
  backup="$backup_root/$plugin_id.backup-$(date +%Y%m%d%H%M%S)-$$"
  mv "$destination" "$backup"
fi
if ! mv "$stage" "$destination"; then
  [ -z "$backup" ] || mv "$backup" "$destination"
  printf '移动插件失败，已尝试恢复旧版。\n' >&2
  exit 1
fi
stage=
printf '已置入插件：%s\n' "$destination"
[ -z "$backup" ] || printf '旧版已备份：%s\n' "$backup"
printf '请保存 Photoshop 文档并手动重启，再检查增效工具中的 PS编辑助手。\n'
