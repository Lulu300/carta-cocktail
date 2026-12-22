import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import type { ServerDouble } from './test/serverDoubles';

// index.ts starts the server and registers process handlers as soon as it is
// imported, so these tests run it in a child process. They start Node directly:
// the tsx command is a parent process that kills the server and exits with 143
// when the server has not acknowledged a relayed SIGTERM within 30 ms.

const BACKEND_DIR = path.resolve(__dirname, '..');

interface ServerProcess {
  child: ChildProcess;
  output: () => string;
  exitCode: Promise<number | null>;
}

let tmpDir: string;
const children: ChildProcess[] = [];

function startServer(port: number, double?: ServerDouble): ServerProcess {
  const preloads = [
    '--import',
    'tsx',
    ...(double ? ['--import', './src/test/serverDoubles.ts'] : []),
  ];
  const child = spawn(process.execPath, [...preloads, 'src/index.ts'], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      SERVER_DOUBLE: double,
      PORT: String(port),
      DATABASE_URL: `file:${path.join(tmpDir, 'server.db')}`,
      JWT_SECRET: '0123456789abcdef0123456789abcdef',
    },
  });
  children.push(child);
  let output = '';
  child.stdout?.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr?.on('data', (chunk) => {
    output += chunk;
  });
  // Unlike `exit`, `close` waits until all the output has been read
  const exitCode = new Promise<number | null>((resolve) =>
    child.on('close', (code) => resolve(code)),
  );
  return { child, output: () => output, exitCode };
}

async function waitForOutput(server: ServerProcess, text: string): Promise<void> {
  while (!server.output().includes(text)) {
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(`Server exited before printing "${text}":\n${server.output()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function occupyPort(): Promise<net.Server> {
  const blocker = net.createServer();
  await new Promise<void>((resolve) => blocker.listen(0, resolve));
  return blocker;
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-server-'));
});

afterEach(() => {
  // A test that failed or timed out may leave its server running (no effect on an ended one)
  children.splice(0).forEach((child) => child.kill('SIGKILL'));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('server process', () => {
  it('should close the server and exit with code 0 on SIGTERM', async () => {
    const server = startServer(0);
    await waitForOutput(server, 'API running on port');

    server.child.kill('SIGTERM');

    expect(await server.exitCode).toBe(0);
    expect(server.output()).toContain('SIGTERM received, shutting down');
    // The last connection closed cleanly, so SQLite removed the WAL files
    expect(fs.readdirSync(tmpDir)).toEqual(['server.db']);
  });

  it('should start even when the uploads check fails', async () => {
    // The database of these tests has no tables, so the uploads check cannot read the cocktails
    const server = startServer(0);
    await waitForOutput(server, 'API running on port');

    expect(server.output()).toContain('[uploads] Startup check of');
    server.child.kill('SIGTERM');
    expect(await server.exitCode).toBe(0);
  });

  it('should exit with code 1 when the database cannot be closed', async () => {
    const server = startServer(0, 'disconnect-rejects');
    await waitForOutput(server, 'API running on port');

    server.child.kill('SIGTERM');

    expect(await server.exitCode).toBe(1);
    expect(server.output()).toContain('Cannot close the database: Error: simulated disconnect');
    expect(server.output()).not.toContain('unhandledRejection');
  });

  it('should exit with code 1 after 10 seconds when closing the database never ends', async () => {
    const server = startServer(0, 'disconnect-hangs');
    await waitForOutput(server, 'API running on port');

    server.child.kill('SIGTERM');

    expect(await server.exitCode).toBe(1);
    expect(server.output()).toContain('[double] 10000 ms timer shortened');
    expect(server.output()).toContain('Shutdown not finished after 10000 ms');
  });

  it('should exit with code 1 before listening when the translations fail to load', async () => {
    const server = startServer(0, 'i18n-rejects');

    expect(await server.exitCode).toBe(1);
    expect(server.output()).toContain('simulated i18n failure');
    expect(server.output()).not.toContain('API running on port');
  });

  it('should exit with code 1 when the port is already in use', async () => {
    const blocker = await occupyPort();
    const port = (blocker.address() as net.AddressInfo).port;
    try {
      const server = startServer(port);

      expect(await server.exitCode).toBe(1);
      expect(server.output()).toContain(`Cannot listen on port ${port}`);
      expect(server.output()).not.toContain('API running on port');
    } finally {
      blocker.close();
    }
  });
});
