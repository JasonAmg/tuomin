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
  // 1) 先删 Tag（否则删 Release 后 tag 可能被 GitHub 自动清理，导致 422）
  const tagStatus = await del(`${api}/git/refs/tags/${tag}`);
  console.log(`Tag DELETE ${tag} -> HTTP ${tagStatus}`);

  // 2) 再删 Release
  const relStatus = await del(`${api}/releases/tags/${tag}`);
  console.log(`Release DELETE ${tag} -> HTTP ${relStatus}`);

  // 3) 接受 2xx（成功）+ 404（不存在）+ 422（tag 已被清理/格式异常）
  const okCodes = [200, 202, 204, 404, 422];
  const ok = okCodes.includes(relStatus) && okCodes.includes(tagStatus);
  if (!ok) {
    console.error(`Unexpected status. Release: ${relStatus}, Tag: ${tagStatus}`);
    process.exit(1);
  }
})().catch((e) => {
  console.error('Cleanup failed:', e);
  process.exit(1);
});
