// src/updater.ts
// Tauri 在线更新封装：检查 → 下载 → 安装
import { check } from '@tauri-apps/plugin-updater';
import { ask, message } from '@tauri-apps/plugin-dialog';

let checking = false;

/** 手动检查更新；发现新版本时弹窗询问是否下载 */
export async function checkForUpdates(manual = false): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const update = await check();
    if (!update) {
      if (manual) await message('当前已是最新版本', { title: '检查更新' });
      return;
    }
    const ok = await ask(
      `发现新版本 ${update.version}，是否立即下载并安装？\n\n${update.body || ''}`,
      { title: '发现新版本', kind: 'info' }
    );
    if (!ok) return;

    let downloaded = 0;
    let contentLength = 0;
    await update.downloadAndInstall((event) => {
      switch (event.event) {
        case 'Started':
          contentLength = event.data.contentLength ?? 0;
          break;
        case 'Progress':
          downloaded += event.data.chunkLength;
          // 可在主窗口通过某种方式展示进度；这里只打印日志
          console.log(`下载进度 ${Math.round((downloaded / contentLength) * 100)}%`);
          break;
        case 'Finished':
          console.log('下载完成，准备安装');
          break;
      }
    });

    await message('更新已下载，点击确定重启应用完成安装。', { title: '安装更新' });
    // 调用 Tauri 进程插件重启应用，更新会在重启时生效
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (err) {
    console.error('检查更新失败', err);
    if (manual) await message(`检查更新失败：${String(err)}`, { title: '检查更新', kind: 'error' });
  } finally {
    checking = false;
  }
}
