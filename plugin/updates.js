"use strict";

const RELEASES_API = "https://api.github.com/repos/wscn1/ps-edit-assistant/releases/latest";
const RELEASES_URL = "https://github.com/wscn1/ps-edit-assistant/releases";

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ""));
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  const a = parseVersion(left), b = parseVersion(right);
  if (!a || !b) throw new Error("无法比较插件版本。");
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}

function releaseFromResponse(data) {
  if (!data || data.draft || data.prerelease || !parseVersion(data.tag_name)) throw new Error("GitHub 未返回有效的正式版本。");
  const url = RELEASES_URL + "/tag/" + data.tag_name;
  if (data.html_url !== url) throw new Error("GitHub 返回的发布地址无效。");
  return { version: data.tag_name.replace(/^v/, ""), url };
}

async function checkLatest(currentVersion, request = fetch) {
  if (!parseVersion(currentVersion)) throw new Error("当前插件版本无效。");
  const response = await request(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(response.status === 403 ? "GitHub 查询次数受限，请稍后重试。" : "无法获取 GitHub 发布版本。");
  const release = releaseFromResponse(await response.json());
  return Object.assign(release, { available: compareVersions(release.version, currentVersion) > 0 });
}

module.exports = { RELEASES_URL, parseVersion, compareVersions, releaseFromResponse, checkLatest };
