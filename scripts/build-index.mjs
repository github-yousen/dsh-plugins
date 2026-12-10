#!/usr/bin/env node
/**
 * Validate every package and generate the format-1 plugin market index.
 *
 * Usage:
 *   node scripts/build-index.mjs                 # validate only
 *   node scripts/build-index.mjs --write         # also write index.json + site/icons/
 *   node scripts/build-index.mjs --commit <sha>  # pin the git source to a commit
 *
 * The index is what Plugins -> Discover -> Index sources reads. Each version's
 * source is the monorepo itself, pinned to a commit, with `path` naming the
 * package directory, so one repository serves every plugin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const packagesDir = path.join(root, 'packages');

const argv = process.argv.slice(2);
const flag = name => argv.includes(name);
const option = name => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
};

const REPOSITORY = option('--repository') ?? 'https://github.com/github-yousen/dsh-plugins';
const COMMIT = option('--commit');
const PUBLISH_TIME = Number(option('--timestamp') ?? Math.floor(Date.now() / 1000));
const write = flag('--write');

const fail = message => {
  console.error('FAIL: ' + message);
  process.exitCode = 1;
};

const CATEGORIES = {
  browser: { en: 'Browser', zh: '浏览器' },
  writing: { en: 'Writing', zh: '写作' },
  session: { en: 'Session', zh: '会话' },
  model: { en: 'Model', zh: '模型' },
  workflow: { en: 'Workflow', zh: '工作流' },
  learning: { en: 'Learning', zh: '学习' },
  tools: { en: 'Tools', zh: '工具' },
  ui: { en: 'Interface', zh: '界面' },
};

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * A package directory is publishable when it declares a bundle patch.
 *
 * `private: true` is an npm guard that stops an accidental `npm publish` to the
 * registry; it says nothing about distribution. A format-1 index installs a
 * commit-pinned Git subdirectory, which never consults that flag, and the DSH
 * validator does not check it either — it only applies to bundles shipped
 * inside the DSH installation. Listed packages are therefore allowed to stay
 * private so their authors keep the publish guard.
 */
function readPackage(dir) {
  const manifest = readJson(path.join(dir, 'package.json'));
  const problems = [];
  if (typeof manifest.dsh?.bundle?.patch !== 'string') problems.push('package.json declares no dsh.bundle.patch');
  else if (!fs.existsSync(path.join(dir, manifest.dsh.bundle.patch))) problems.push('dsh.bundle.patch file is missing');
  if (typeof manifest.name !== 'string' || manifest.name === '') problems.push('package.json has no name');
  if (typeof manifest.version !== 'string' || manifest.version === '') problems.push('package.json has no version');
  for (const file of ['README.md', 'LICENSE', 'icon.svg']) {
    if (!fs.existsSync(path.join(dir, file))) problems.push('missing ' + file);
  }
  for (const language of ['en', 'zh']) {
    const locale = path.join(dir, 'locale', language + '.json');
    if (!fs.existsSync(locale)) { problems.push('missing locale/' + language + '.json'); continue; }
    const meta = readJson(locale).meta;
    if (!meta?.title || !meta?.description) problems.push('locale/' + language + '.json lacks meta.title or meta.description');
  }
  return { manifest, problems };
}

/** The display strings a locale declares, falling back to the manifest description. */
function localized(dir, manifest, field) {
  const out = {};
  for (const language of ['en', 'zh']) {
    const file = path.join(dir, 'locale', language + '.json');
    if (!fs.existsSync(file)) continue;
    const meta = readJson(file).meta ?? {};
    const value = field === 'title' ? meta.title : meta.description;
    if (typeof value === 'string' && value !== '') out[language] = value;
  }
  if (Object.keys(out).length === 0 && typeof manifest[field] === 'string') out.en = manifest[field];
  return out;
}

const categoryOf = name => ({
  'workbuddy-browser': 'browser',
  'novel-mode': 'writing',
  'session-bridge': 'session',
  'cb-model-sync': 'model',
  'superagent-lite': 'workflow',
  'learning-quiz': 'learning',
  'nu-executor': 'tools',
  'one-liner': 'ui',
  'force-steer': 'session',
  'message-actions': 'session',
  'visualizer': 'ui',
})[name] ?? 'workflow';

const names = fs.readdirSync(packagesDir).filter(name => fs.statSync(path.join(packagesDir, name)).isDirectory()).sort();
const plugins = [];
const icons = new Map();

for (const name of names) {
  const dir = path.join(packagesDir, name);
  const { manifest, problems } = readPackage(dir);
  for (const problem of problems) fail(`${name}: ${problem}`);
  if (problems.length) continue;

  const category = categoryOf(name);
  const icon = 'icons/' + name + '.svg';
  icons.set(name, path.join(dir, 'icon.svg'));

  const entry = {
    name: manifest.name,
    title: localized(dir, manifest, 'title'),
    description: localized(dir, manifest, 'description'),
    icon,
    author: manifest.author?.name ?? 'yousen',
    homepage: manifest.homepage,
    repository: { url: REPOSITORY, directory: 'packages/' + name },
    metadata: {
      category,
      keywords: manifest.keywords ?? [],
    },
    versions: [{
      version: manifest.version,
      publishTimestamp: PUBLISH_TIME,
      source: {
        type: 'git',
        url: REPOSITORY,
        ...(COMMIT === undefined ? {} : { commit: COMMIT }),
        path: 'packages/' + name,
      },
      ...(manifest.engines?.dsh === undefined ? {} : { engines: { dsh: manifest.engines.dsh } }),
    }],
  };
  if (entry.homepage === undefined) delete entry.homepage;
  plugins.push(entry);
}

const index = {
  format: 1,
  title: { en: 'Yousen DSH plugins', zh: 'Yousen 的 DSH 插件' },
  description: {
    en: 'Personal DeepSeek Harness plugins: browser control, novel writing, session bridge, model sync, task orchestration and quizzes.',
    zh: '个人 DeepSeek Harness 插件合集：浏览器操控、小说写作、会话桥、模型同步、任务统筹与学习测验。',
  },
  metadata: {
    categories: Object.fromEntries(Object.entries(CATEGORIES).map(([id, title]) => [id, { title }])),
  },
  plugins,
};

if (process.exitCode === 1) {
  console.error('\nindex not written; fix the problems above');
  process.exit(1);
}

if (COMMIT === undefined) {
  console.warn('note: no --commit given, so every version pins the placeholder commit below.');
  console.warn('      The index validates but cannot be installed until a real commit is pinned.');
  index.plugins.forEach(plugin => { plugin.versions[0].source.commit = '0'.repeat(40); });
}

if (!write) {
  console.log(JSON.stringify(index, undefined, 2));
  console.error(`\nOK: ${plugins.length} packages validated. Re-run with --write --commit <sha> to publish.`);
} else {
  const siteDir = path.join(root, 'site');
  const iconDir = path.join(siteDir, 'icons');
  fs.mkdirSync(iconDir, { recursive: true });
  for (const [name, source] of icons) fs.copyFileSync(source, path.join(iconDir, name + '.svg'));
  fs.writeFileSync(path.join(siteDir, 'index.json'), JSON.stringify(index, undefined, 2) + '\n');
  console.log(`wrote site/index.json and ${icons.size} icons (${plugins.length} plugins)`);
}
