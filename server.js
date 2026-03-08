const express = require('express');
const cors = require('cors');
const { execSync, exec } = require('child_process');
const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const archiver = require('archiver');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

const WORK_DIR = path.join(__dirname, 'workspace');
const PENGUINMOD_REPO = 'https://github.com/PenguinMod/PenguinMod-Gui.git';

// Ensure workspace dir exists
if (!fs.existsSync(WORK_DIR)) fs.mkdirSync(WORK_DIR, { recursive: true });

// ─── STATUS ──────────────────────────────────────────────────────────────────
app.get('/api/status', (req, res) => {
  const baseReady = fs.existsSync(path.join(WORK_DIR, 'base', 'package.json'));
  res.json({ ok: true, baseReady });
});

// ─── CLONE BASE ───────────────────────────────────────────────────────────────
app.post('/api/clone-base', async (req, res) => {
  const baseDir = path.join(WORK_DIR, 'base');

  if (fs.existsSync(path.join(baseDir, 'package.json'))) {
    return res.json({ ok: true, message: 'Base already cloned' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (msg) => res.write(`data: ${JSON.stringify({ msg })}\n\n`);

  try {
    send('Cloning PenguinMod from GitHub (this may take a minute)...');
    if (fs.existsSync(baseDir)) fs.rmSync(baseDir, { recursive: true });

    await new Promise((resolve, reject) => {
      const proc = exec(
        `git clone --depth=1 ${PENGUINMOD_REPO} ${baseDir}`,
        { timeout: 300000 }
      );
      proc.stdout.on('data', d => send(d.toString().trim()));
      proc.stderr.on('data', d => send(d.toString().trim()));
      proc.on('close', code => code === 0 ? resolve() : reject(new Error('Clone failed')));
    });

    send('✅ PenguinMod cloned successfully!');
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
  }
  res.end();
});

// ─── BUILD MOD ────────────────────────────────────────────────────────────────
app.post('/api/build-mod', async (req, res) => {
  const { modConfig } = req.body;
  const buildId = uuidv4().slice(0, 8);
  const baseDir = path.join(WORK_DIR, 'base');
  const modDir = path.join(WORK_DIR, 'builds', buildId);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (msg, progress) =>
    res.write(`data: ${JSON.stringify({ msg, progress })}\n\n`);

  try {
    if (!fs.existsSync(path.join(baseDir, 'package.json'))) {
      res.write(`data: ${JSON.stringify({ error: 'Base not cloned yet. Clone PenguinMod first!' })}\n\n`);
      return res.end();
    }

    // 1. Copy base to mod dir
    send('📁 Copying base files...', 5);
    fs.mkdirSync(modDir, { recursive: true });
    execSync(`cp -r ${baseDir}/. ${modDir}/`);

    // 2. Apply mod info
    send('📝 Applying mod metadata...', 15);
    await applyModInfo(modDir, modConfig);

    // 3. Apply custom blocks
    if (modConfig.blocks && modConfig.blocks.length > 0) {
      send(`🧱 Injecting ${modConfig.blocks.length} custom block(s)...`, 30);
      await applyCustomBlocks(modDir, modConfig);
    }

    // 4. Apply extensions
    if (modConfig.extensions && modConfig.extensions.length > 0) {
      send(`🔌 Enabling ${modConfig.extensions.length} extension(s)...`, 45);
      await applyExtensions(modDir, modConfig);
    }

    // 5. Apply theme/branding
    if (modConfig.branding) {
      send('🎨 Applying branding...', 55);
      await applyBranding(modDir, modConfig.branding);
    }

    // 6. Apply custom costumes
    if (modConfig.costumes && modConfig.costumes.length > 0) {
      send(`👗 Adding ${modConfig.costumes.length} custom costume(s)...`, 65);
      await applyCostumes(modDir, modConfig.costumes);
    }

    // 7. Create extension files
    if (modConfig.customExtensions && modConfig.customExtensions.length > 0) {
      send('⚙️ Writing custom extension files...', 75);
      await writeCustomExtensions(modDir, modConfig.customExtensions);
    }

    // 8. Generate README
    send('📄 Generating README...', 85);
    await generateReadme(modDir, modConfig);

    // 9. ZIP
    send('📦 Creating ZIP archive...', 92);
    const zipPath = path.join(WORK_DIR, 'builds', `${buildId}.zip`);
    await createZip(modDir, zipPath);

    send('✅ Build complete!', 100);
    res.write(`data: ${JSON.stringify({ done: true, buildId })}\n\n`);

    // Cleanup mod dir after 5 min
    setTimeout(() => {
      try { fs.rmSync(modDir, { recursive: true }); } catch {}
    }, 300000);

  } catch (err) {
    console.error(err);
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
  }
  res.end();
});

// ─── DOWNLOAD ─────────────────────────────────────────────────────────────────
app.get('/api/download/:buildId', (req, res) => {
  const zipPath = path.join(WORK_DIR, 'builds', `${req.params.buildId}.zip`);
  if (!fs.existsSync(zipPath)) return res.status(404).json({ error: 'Build not found' });

  res.setHeader('Content-Disposition', `attachment; filename="my-penguinmod.zip"`);
  res.setHeader('Content-Type', 'application/zip');
  fs.createReadStream(zipPath).pipe(res);

  // Cleanup after download
  setTimeout(() => { try { fs.unlinkSync(zipPath); } catch {} }, 60000);
});

// ─── HELPERS ──────────────────────────────────────────────────────────────────

async function applyModInfo(modDir, config) {
  const pkgPath = path.join(modDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return;

  const pkg = JSON.parse(await fsp.readFile(pkgPath, 'utf8'));
  pkg.name = config.modId || 'my-penguinmod';
  pkg.version = config.version || '1.0.0';
  pkg.description = config.description || '';
  await fsp.writeFile(pkgPath, JSON.stringify(pkg, null, 2));

  // Patch src/lib/brand.js or similar if exists
  const brandFiles = [
    'src/lib/brand.js',
    'src/components/menu-bar/menu-bar.jsx',
  ];
  for (const f of brandFiles) {
    const fp = path.join(modDir, f);
    if (fs.existsSync(fp)) {
      let content = await fsp.readFile(fp, 'utf8');
      if (config.modName) {
        content = content.replace(/PenguinMod/g, config.modName);
      }
      await fsp.writeFile(fp, content);
    }
  }
}

async function applyCustomBlocks(modDir, config) {
  // Write a custom extension file that registers all custom blocks
  const extDir = path.join(modDir, 'src', 'extensions', config.modId || 'customMod');
  fs.mkdirSync(extDir, { recursive: true });

  const blocks = config.blocks;
  const extId = (config.modId || 'customMod').replace(/[^a-zA-Z0-9]/g, '');

  const blocksCode = blocks.map(b => {
    const argsObj = b.args && b.args.length > 0
      ? `{\n          ${b.args.map(a =>
          `${a.name}: { type: Scratch.ArgumentType.${(a.type || 'string').toUpperCase()}, defaultValue: '${a.default || ''}' }`
        ).join(',\n          ')}\n        }`
      : '{}';

    return `    {
      opcode: '${b.id}',
      blockType: Scratch.BlockType.${(b.type || 'command').toUpperCase()},
      text: '${b.name}',
      arguments: ${argsObj}
    }`;
  }).join(',\n');

  const methods = blocks.map(b => {
    const argNames = b.args ? b.args.map(a => a.name).join(', ') : '';
    const body = (b.code || '// TODO: implement').split('\n').map(l => '    ' + l).join('\n');
    return `  ${b.id}({ ${argNames} }, util) {\n${body}\n  }`;
  }).join('\n\n');

  const extCode = `// Auto-generated by PenguinMod Mod Creator
// Extension: ${config.modName || 'Custom Mod'} - ${extId}

(function(Scratch) {
  'use strict';

  class ${extId.charAt(0).toUpperCase() + extId.slice(1)}Extension {
    getInfo() {
      return {
        id: '${extId}',
        name: '${config.modName || 'Custom Mod'}',
        color1: '${blocks[0]?.color || '#4a90d9'}',
        blocks: [
${blocksCode}
        ]
      };
    }

${methods}
  }

  Scratch.extensions.register(new ${extId.charAt(0).toUpperCase() + extId.slice(1)}Extension());
})(Scratch);
`;

  await fsp.writeFile(path.join(extDir, 'index.js'), extCode);

  // Try to register the extension in the extensions list
  const extListPath = path.join(modDir, 'src', 'lib', 'libraries', 'extensions', 'index.jsx');
  if (fs.existsSync(extListPath)) {
    let content = await fsp.readFile(extListPath, 'utf8');
    const entry = `
// Auto-added by Mod Creator
import ${extId}Extension from '../../../extensions/${extId}/index.js';
`;
    // Prepend import if not already there
    if (!content.includes(`${extId}Extension`)) {
      content = entry + content;
      await fsp.writeFile(extListPath, content);
    }
  }
}

async function applyExtensions(modDir, config) {
  // Write a loader file that enables specified extensions by default
  const loaderPath = path.join(modDir, 'src', 'lib', 'mod-extensions-loader.js');
  const code = `// Auto-generated extension loader
export const MOD_DEFAULT_EXTENSIONS = ${JSON.stringify(config.extensions)};
export const MOD_CUSTOM_EXTENSION_URLS = ${JSON.stringify(config.customExtUrls || [])};
`;
  await fsp.writeFile(loaderPath, code);
}

async function applyBranding(modDir, branding) {
  // Replace favicon and title
  const indexPath = path.join(modDir, 'src', 'playground', 'index.ejs');
  if (fs.existsSync(indexPath)) {
    let content = await fsp.readFile(indexPath, 'utf8');
    if (branding.siteName) content = content.replace(/<title>.*?<\/title>/, `<title>${branding.siteName}</title>`);
    await fsp.writeFile(indexPath, content);
  }

  // Write branding config
  const brandingPath = path.join(modDir, 'src', 'lib', 'mod-branding.js');
  await fsp.writeFile(brandingPath, `export default ${JSON.stringify(branding, null, 2)};\n`);
}

async function applyCostumes(modDir, costumes) {
  const costumeDir = path.join(modDir, 'src', 'lib', 'libraries', 'costumes', 'mod-costumes');
  fs.mkdirSync(costumeDir, { recursive: true });

  // Write costume manifest
  const manifest = costumes.map(c => ({
    name: c.name,
    md5ext: c.filename,
    tags: c.tags || ['mod'],
  }));
  await fsp.writeFile(
    path.join(costumeDir, 'index.json'),
    JSON.stringify(manifest, null, 2)
  );
}

async function writeCustomExtensions(modDir, extensions) {
  for (const ext of extensions) {
    const extDir = path.join(modDir, 'src', 'extensions', ext.id);
    fs.mkdirSync(extDir, { recursive: true });
    await fsp.writeFile(path.join(extDir, 'index.js'), ext.code || '// Empty extension');
  }
}

async function generateReadme(modDir, config) {
  const readme = `# ${config.modName || 'My PenguinMod'}

> Generated with [PenguinMod Mod Creator](https://github.com/PenguinMod/PenguinMod-Gui)

## Info
- **Mod ID:** ${config.modId || 'myMod'}
- **Version:** ${config.version || '1.0.0'}
- **Description:** ${config.description || ''}

## Custom Blocks (${(config.blocks || []).length})
${(config.blocks || []).map(b => `- \`${b.name}\` — ${b.type}`).join('\n') || 'None'}

## Extensions Enabled
${(config.extensions || []).map(e => `- ${e}`).join('\n') || 'None'}

## How to Build & Run

\`\`\`bash
npm install
npm start
\`\`\`

To build for production:
\`\`\`bash
npm run build
\`\`\`

## Based on
- [PenguinMod](https://penguinmod.com) 🐧
`;
  await fsp.writeFile(path.join(modDir, 'README.md'), readme);
}

async function createZip(sourceDir, destPath) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(destPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);

    // Exclude node_modules and .git to keep zip small
    archive.glob('**/*', {
      cwd: sourceDir,
      ignore: ['node_modules/**', '.git/**', '*.log', '.DS_Store', 'dist/**']
    });

    archive.finalize();
  });
}

// ─── START ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🐧 PenguinMod Mod Creator running on http://localhost:${PORT}`));
