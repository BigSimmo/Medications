#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const configPath = path.join(repoRoot, '.project-boundary.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const expectedPort = Number(config.expectedDevPort || 8081);
const isTrustedGitHubActions = process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true';

function runPowerShellScript() {
  const scriptPath = path.join(repoRoot, 'scripts', 'ensure-project-port.ps1');
  const candidates = process.platform === 'win32' ? ['powershell', 'pwsh'] : ['pwsh', 'powershell'];
  for (const cmd of candidates) {
    try {
      execFileSync(cmd, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
        stdio: 'inherit',
        cwd: repoRoot,
      });
      return;
    } catch (error) {
      if (error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  throw new Error('[project-port] No PowerShell runtime found.');
}

function checkPortFree() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        reject(new Error(`[project-port] Port ${expectedPort} is already in use.`));
      } else {
        reject(err);
      }
    });
    server.once('listening', () => {
      server.close((closeErr) => {
        if (closeErr) return reject(closeErr);
        resolve();
      });
    });
    server.listen(expectedPort, '127.0.0.1');
  });
}

(async () => {
  try {
    if (isTrustedGitHubActions) {
      await checkPortFree();
      console.log(`[project-port] OK: port ${expectedPort} is free (GitHub Actions Node fallback).`);
      return;
    }
    if (process.platform === 'win32') {
      runPowerShellScript();
      return;
    }
    try {
      runPowerShellScript();
      return;
    } catch (err) {
      if (!String(err.message || err).includes('No PowerShell runtime found')) throw err;
    }
    await checkPortFree();
    console.log(`[project-port] OK: port ${expectedPort} is free (Node fallback).`);
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
})();
