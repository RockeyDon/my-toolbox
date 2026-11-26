import sharp from 'sharp';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const temporary = await mkdtemp(join(tmpdir(), 'toolbox-icons-'));
const source = join(temporary, 'toolbox.png');
try {
  await sharp('desktop/icons/toolbox.svg').resize(1024, 1024).png().toFile(source);
  const result = spawnSync('pnpm', ['exec', 'tauri', 'icon', source, '--output', temporary], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('图标生成失败');
  await mkdir('desktop/icons', { recursive: true });
  for (const name of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.icns']) {
    await copyFile(join(temporary, name), join('desktop/icons', name));
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
