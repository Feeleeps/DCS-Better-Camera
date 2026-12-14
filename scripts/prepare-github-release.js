const crypto = require('crypto');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')
);

const version = pkg.version;
const productName = pkg.build?.productName || 'DCS Better Camera';
const publishCfg = Array.isArray(pkg.build?.publish)
  ? pkg.build.publish[0]
  : pkg.build?.publish;
const repoSlug =
  publishCfg?.owner && publishCfg?.repo
    ? `${publishCfg.owner}/${publishCfg.repo}`
    : 'Feeleeps/DCS-Better-Camera';

const releaseDir = path.join(rootDir, pkg.build?.directories?.output || 'release');
const uploadRoot = path.join(releaseDir, 'github-upload');
const assetsDir = path.join(uploadRoot, 'assets');

fs.rmSync(uploadRoot, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

const candidateFiles = [
  `${productName} Setup ${version}.exe`,
  `${productName} Setup ${version}.exe.blockmap`,
  'latest.yml',
  `${productName} ${version}.exe`,
];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

const copiedAssets = [];
const checksums = [];

for (const fileName of candidateFiles) {
  const src = path.join(releaseDir, fileName);
  if (!fs.existsSync(src)) {
    throw new Error(`Expected release asset not found: ${src}`);
  }
  const dest = path.join(assetsDir, fileName);
  fs.copyFileSync(src, dest);
  const size = fs.statSync(dest).size;
  copiedAssets.push({ fileName, size });
  if (fileName.endsWith('.exe')) {
    checksums.push({ fileName, size, sha256: sha256File(dest) });
  }
}

function readChangelogSection(ver) {
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  if (!fs.existsSync(changelogPath)) return null;
  const raw = fs.readFileSync(changelogPath, 'utf8');
  const escaped = ver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headerRe = new RegExp(`^##\\s+v?${escaped}\\s*$`, 'm');
  const match = headerRe.exec(raw);
  if (!match) return null;
  const start = match.index + match[0].length;
  const rest = raw.slice(start);
  const nextHeader = /^##\s+/m.exec(rest);
  const section = (nextHeader ? rest.slice(0, nextHeader.index) : rest).trim();
  return section || null;
}

function gitFallbackNotes() {
  try {
    const log = execSync('git log -n 15 --pretty=format:"- %s"', {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return log || '- Maintenance build and bug fixes';
  } catch {
    return '- Maintenance build and bug fixes';
  }
}

const notesBody = readChangelogSection(version) || gitFallbackNotes();
const tagName = `v${version}`;
const releaseTitle = `${productName} ${tagName}`;
const setupFileName = `${productName} Setup ${version}.exe`;
const portableFileName = `${productName} ${version}.exe`;

const descriptionBody = [
  notesBody,
  '',
  '---',
  '',
  '### Installation',
  `- **Recommended (with auto-updates):** Download and run \`${setupFileName}\``,
  `- **Portable (no installer):** Download and run \`${portableFileName}\``,
  '',
  '### Checksums (SHA-256)',
  ...checksums.map(
    (c) => `- \`${c.fileName}\` (${formatMiB(c.size)}): \`${c.sha256}\``
  ),
  '',
  '### License',
  'Licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).',
].join('\n');

const releaseInfoMd = [
  `# GitHub Release Upload Guide — ${releaseTitle}`,
  '',
  `Create release at: https://github.com/${repoSlug}/releases/new`,
  '',
  '## 1. Release Fields (copy & paste)',
  '',
  `- **Tag:** \`${tagName}\``,
  `- **Release title:** \`${releaseTitle}\``,
  `- **Target branch:** \`main\``,
  '',
  '## 2. Files to Drag & Drop',
  '',
  `Open \`release/github-upload/assets/\`, select all **${copiedAssets.length} files** (\`Ctrl+A\`), and drag them into GitHub's **"Attach binaries by dropping them here"** box:`,
  '',
  ...copiedAssets.map((a) => `- \`${a.fileName}\` (${formatMiB(a.size)})`),
  '',
  '> Keep `latest.yml` and `.blockmap` in the upload so auto-updates work for installed users. GitHub converts spaces in `.exe` filenames to hyphens (`-`), which already matches `latest.yml`.',
  '',
  '## 3. Release Description (copy everything below this line)',
  '',
  '```markdown',
  descriptionBody,
  '```',
  '',
].join('\n');

fs.writeFileSync(path.join(uploadRoot, 'RELEASE_INFO.md'), releaseInfoMd, 'utf8');
fs.writeFileSync(
  path.join(uploadRoot, 'release-manifest.json'),
  JSON.stringify(
    {
      version,
      tag: tagName,
      title: releaseTitle,
      repository: repoSlug,
      assetsDir: 'assets',
      files: copiedAssets,
      checksums,
      description: descriptionBody,
      generatedAt: new Date().toISOString(),
    },
    null,
    2
  ) + '\n',
  'utf8'
);

console.log(`Prepared GitHub release folder: ${uploadRoot}`);
console.log(`  Tag:   ${tagName}`);
console.log(`  Title: ${releaseTitle}`);
console.log(`  Assets (${copiedAssets.length}): ${copiedAssets.map((a) => a.fileName).join(', ')}`);
