import z from '@deepseek-ai/schemastery';
import { APPS } from './config.js';
const directory = (description) => z.string().default('').description(description);
export const Config = z.object({
  codebuddyHome: directory('CodeBuddy config directory; blank uses CODEBUDDY_CONFIG_DIR or ~/.codebuddy'),
  codebuddyData: directory('Legacy CodeBuddyExtension/Data directory; blank uses LOCALAPPDATA'),
  workbuddyHome: directory('WorkBuddy config directory; blank uses WORKBUDDY_CONFIG_DIR or ~/.workbuddy'),
  codexHome: directory('Codex directory; blank uses CODEX_HOME or ~/.codex'),
  claudeHome: directory('Claude Code directory; blank uses CLAUDE_CONFIG_DIR or ~/.claude'),
  enabledApps: z.array(z.union(APPS.map(app => z.const(app)))).min(1).default(APPS).description('Sources to scan'),
  maxSessions: z.natural().min(1).max(300).default(100).description('Maximum visible sessions per source'),
  contextTurns: z.natural().min(1).max(40).default(12).description('Maximum recent text messages used as context'),
  maxScanFiles: z.natural().min(100).max(10000).default(2000).description('Maximum files inspected per source'),
  includeArchived: z.boolean().default(false).description('Also list archived Codex sessions'),
});
