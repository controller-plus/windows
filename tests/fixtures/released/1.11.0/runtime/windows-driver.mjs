import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const XBOX_DRIVER_FILE = 'ViGEmBus_1.22.0_x64_x86_arm64.exe';
export const XBOX_DRIVER_ASSET = 'native/' + XBOX_DRIVER_FILE;
export const XBOX_DRIVER_LICENSE = 'native/ViGEmBus-LICENSE.txt';
export const XBOX_DRIVER_SHA256 = '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a';

const installScript = `
$ErrorActionPreference = 'Stop'
$result = @{ exitCode = 1 }
try {
  $os = Get-CimInstance Win32_OperatingSystem
  $result.windows = @{ caption=$os.Caption; version=$os.Version; build=$os.BuildNumber; architecture=$os.OSArchitecture; productType=$os.ProductType }
  $signature = Get-AuthenticodeSignature -LiteralPath $env:CONTROLLER_PLUS_DRIVER_INSTALLER
  $result.signature = [string]$signature.Status
  if ($signature.Status -ne 'Valid') { $result.exitCode = 577; throw 'The driver signature could not be verified.' }
  $arguments = '/quiet /norestart /log "' + $env:CONTROLLER_PLUS_DRIVER_LOG + '"'
  $installer = Start-Process -FilePath $env:CONTROLLER_PLUS_DRIVER_INSTALLER -Verb RunAs -ArgumentList $arguments -Wait -PassThru
  $result.exitCode = $installer.ExitCode
} catch {
  if ($_.Exception.NativeErrorCode -eq 1223 -or $_.Exception.InnerException.NativeErrorCode -eq 1223) { $result.exitCode = 1223 }
  $result.failed = $true
} finally {
  $result | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $env:CONTROLLER_PLUS_DRIVER_RESULT -Encoding UTF8
}
exit $result.exitCode
`;

export function driverFailure(code, details = {}) {
  const suffix = ' Keys and mouse still works. Use Copy a report in the Controller+ tray menu for help.';
  if (code === 1223) return 'Windows approval was cancelled. Choose Install Xbox controller driver and approve the administrator prompt.' + suffix;
  if (code === 577) return 'Windows could not verify the bundled driver signature. Check your connection and Windows security settings, then try again.' + suffix;
  if (details.windows?.productType > 1 && code === 1603) return 'This driver does not support Windows Server. Use a Windows 10 or 11 PC.' + suffix;
  if (code === 5 || code === 225 || code === 226) return 'Windows security blocked driver setup. Check Windows Security protection history.' + suffix;
  return 'The Xbox controller driver could not be installed' + (Number.isInteger(code) ? ' (setup code ' + code + ')' : '') + '. Check Windows Security and try again.' + suffix;
}

export async function installXboxDriver({ asset, platform = process.platform, spawnProcess = spawn, directory } = {}) {
  if (platform !== 'win32') throw new Error('Windows is required.');
  const bytes = await asset(XBOX_DRIVER_ASSET);
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== XBOX_DRIVER_SHA256)
    throw new Error('The bundled Xbox driver is damaged. Download Controller+ again. Keys and mouse still works.');
  const extraction = await fs.mkdtemp(path.join(os.tmpdir(), 'controller-plus-driver-'));
  try {
    const file = path.join(extraction, XBOX_DRIVER_FILE);
    await fs.writeFile(file, bytes, { mode: 0o700, flag: 'wx' });
    await fs.writeFile(path.join(extraction, 'LICENSE.txt'), await asset(XBOX_DRIVER_LICENSE));
    return await launchXboxDriverInstaller(file, { platform, spawnProcess, directory });
  } finally { await fs.rm(extraction, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}); }
}

export async function launchXboxDriverInstaller(file, { platform = process.platform, spawnProcess = spawn, directory } = {}) {
  if (platform !== 'win32') throw new Error('Windows is required.');
  const temporary = !directory;
  directory ||= await fs.mkdtemp(path.join(os.tmpdir(), 'controller-plus-driver-log-'));
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const log = path.join(directory, 'install.log'), resultFile = path.join(directory, 'result.json');
  await Promise.all([fs.rm(log, { force: true }), fs.rm(resultFile, { force: true })]);
  const env = { ...process.env, CONTROLLER_PLUS_DRIVER_INSTALLER: file, CONTROLLER_PLUS_DRIVER_LOG: log, CONTROLLER_PLUS_DRIVER_RESULT: resultFile };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
  let code, details = {};
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawnProcess(path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(installScript, 'utf16le').toString('base64')],
        { shell: false, windowsHide: true, stdio: 'ignore', env });
      child.once('error', reject); child.once('exit', resolve);
    });
    details = JSON.parse((await fs.readFile(resultFile, 'utf8').catch(() => '{}')).replace(/^\uFEFF/, ''));
    code = details.exitCode ?? code;
    if (![0, 1641, 3010].includes(code)) throw Object.assign(new Error(driverFailure(code, details)), { code: 'driver_setup_failed', exitCode: code });
    return { restartRequired: code !== 0, exitCode: code };
  } catch (error) {
    if (error.code !== 'driver_setup_failed') throw Object.assign(new Error(driverFailure(error.errno)), { code: 'driver_launch_failed' });
    throw error;
  } finally { if (temporary) await fs.rm(directory, { recursive: true, force: true }); }
}

// Reports deliberately exclude pairing data, owner URLs, phone names and TLS keys.
export async function windowsReport({ directory, backend, version }) {
  const logs = path.join(directory, 'windows-driver');
  const result = await fs.readFile(path.join(logs, 'result.json'), 'utf8').catch(() => '{}');
  let details; try { details = JSON.parse(result.replace(/^\uFEFF/, '')); } catch { details = {}; }
  let bytes = await fs.readFile(path.join(logs, 'install.log')).catch(() => Buffer.alloc(0));
  let log = bytes[0] === 255 && bytes[1] === 254 ? bytes.toString('utf16le').slice(1) : bytes.toString('utf8');
  const safe = ({ os, gamepadBackend, vigemBus, gamepadAvailable, systemAvailable, phase, driverInstall, driverMessage, controllerCheck, errorCode, error }) =>
    ({ os, gamepadBackend, vigemBus, gamepadAvailable, systemAvailable, phase, driverInstall, driverMessage, controllerCheck, errorCode, error });
  const report = JSON.stringify({ product: 'Controller+', version, generated: new Date().toISOString(),
    windows: details.windows || { release: os.release(), architecture: os.machine() }, installer: details,
    helperProbe: safe(backend), installerSHA256: XBOX_DRIVER_SHA256, installLog: log.slice(-500000) }, null, 2);
  // Installer logs contain local account/profile paths. Redact before saving or copying.
  return report.replace(/C:\\\\Users\\\\[^\\\r\n"]+/gi, 'C:\\\\Users\\\\[user]')
    .split(os.homedir().replaceAll('\\', '\\\\')).join('[home]')
    .split(os.homedir()).join('[home]');
}
