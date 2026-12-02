import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export async function localServer(t) {
  const dir = await mkdtemp(join(tmpdir(), 'vagro-api-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../../', import.meta.url),
    env: { PORT: '0', DATA_FILE: join(dir, 'world.json') },
    stdio: ['ignore', 'pipe', 'ignore']
  });
  const closed = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    const match = line.match(/on http:\/\/localhost:(\d+) - storage:/);
    if (match) return 'http://127.0.0.1:' + match[1];
  }
  throw new Error('Local game server exited before listening');
}
