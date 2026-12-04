import path from 'node:path';
import os from 'node:os';
import { resolveHome, optionsOf, text } from './lib/shared.js';

export const APPS = ['codebuddy', 'workbuddy', 'codex', 'claude-code'];
export const APP_NAMES = {
  codebuddy: 'CodeBuddy', workbuddy: 'WorkBuddy', codex: 'Codex', 'claude-code': 'Claude Code',
};
export const DEFAULTS = {
  codebuddyHome: '', codebuddyData: '', workbuddyHome: '', codexHome: '', claudeHome: '',
  enabledApps: APPS, maxSessions: 100, contextTurns: 12, maxScanFiles: 2000, includeArchived: false,
};
export function normalizeConfig(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Configuration must be an object');
  const merged = { ...DEFAULTS, ...value };
  if (!Array.isArray(merged.enabledApps)) throw new Error('Session sources must be an array');
  const apps = merged.enabledApps;
  if (!apps.length || apps.some(app => !APPS.includes(app))) throw new Error('Unknown or empty session source selection');
  if (typeof merged.includeArchived !== 'boolean') throw new Error('includeArchived must be a boolean');
  for (const [key, min, max] of [['maxSessions', 1, 300], ['contextTurns', 1, 40], ['maxScanFiles', 100, 10000]]) {
    if (!Number.isInteger(merged[key]) || merged[key] < min || merged[key] > max) throw new Error('Invalid ' + key + ' limit');
  }
  for (const key of ['codebuddyHome', 'codebuddyData', 'workbuddyHome', 'codexHome', 'claudeHome']) {
    if (typeof merged[key] !== 'string') throw new Error('Session directories must be strings');
    merged[key] = text(merged[key]).trim();
    if (merged[key]) merged[key] = path.resolve(merged[key].replace(/^~(?=[\\/]|$)/, os.homedir()));
  }
  return { ...merged, ...optionsOf(merged), contextTurns: Math.max(1, optionsOf(merged).contextTurns), enabledApps: [...new Set(apps)] };
}
export function sourceRoots(config) {
  return {
    codebuddy: [resolveHome(config.codebuddyHome, 'CODEBUDDY_CONFIG_DIR', '.codebuddy')],
    workbuddy: [resolveHome(config.workbuddyHome, 'WORKBUDDY_CONFIG_DIR', '.workbuddy')],
    codex: [resolveHome(config.codexHome, 'CODEX_HOME', '.codex')],
    'claude-code': [resolveHome(config.claudeHome, 'CLAUDE_CONFIG_DIR', '.claude')],
  };
}
