// 删除指定版本的 GitHub Release 和对应 tag，避免同名资源冲突
// 用法：node scripts/cleanup-release.mjs <repo> <version> [token]
//   repo    格式 "owner/repo"，例如 "JasonAmg/tuomin"
//   version 纯版本号，例如 "0.1.3"（会自动加 v 前缀）
//   token   GitHub Token；省略时读取 GITHUB_TOKEN 环境变量

const [, , repo, version, tokenArg] = process.argv;
const token = tokenArg || process.env.GITHUB_TOKEN;

if (!repo || !version) {
  console.error('Usage: node scripts/cleanup-release.mjs <owner/repo> <version> [token]');
  process.exit(1);
}
if (!token) {
  console.error('GITHUB_TOKEN is required');
  process.exit(1);
}

const tag = `v${version}`;
const api = `https://api.github.com/repos/${repo}`;
const headers = {
  Authorization: `token ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
};

async function del(url) {
  const r = await fetch(url, { method: 'DELETE', headers });
  return r.status;
}

(async () => {
  // 1) 删 Release（注意：删 Release 不会自动删 tag）
  const relStatus = await del(`${api}/releases/tags/${tag}`);
  console.log(`Release DELETE ${tag} -> HTTP ${relStatus}`);

  // 2) 删 Tag（避免 tauri-action 因 tag 已存在导致流程异常）
  const tagStatus = await del(`${api}/git/refs/tags/${tag}`);
  console.log(`Tag DELETE ${tag} -> HTTP ${tagStatus}`);

  // 3) 忽略 404（资源不存在），其余非 2xx 视为失败
  const ok = [200, 202, 204, 404].includes(relStatus) && [200, 202, 204, 404].includes(tagStatus);
  if (!ok) process.exit(1);
})().catch((e) => {
  console.error('Cleanup failed:', e);
  process.exit(1);
});
