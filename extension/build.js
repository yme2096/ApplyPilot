const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const EXT_DIR = __dirname;
const SRC_DIR = path.join(EXT_DIR, 'src');
const cloud = process.argv.includes('--cloud');
const origin = process.env.APPLYPILOT_CLOUD_ORIGIN || 'https://applypilot-real-free.onrender.com';
if (cloud && !/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.onrender\.com$/.test(origin))
  throw new Error('Use an exact HTTPS Render service origin.');
const output = cloud ? path.join(EXT_DIR, 'cloud') : EXT_DIR;
const DIST_DIR = path.join(output, 'dist');
if (cloud) {
  fs.mkdirSync(output, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  manifest.host_permissions = [...manifest.content_scripts[0].matches, origin + '/*'];
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.copyFileSync(path.join(EXT_DIR, 'popup.html'), path.join(output, 'popup.html'));
}
function target(source) {
  return cloud ? source.replaceAll('http://localhost:8081/api', origin + '/api')
    .replaceAll('http://localhost:8081', origin)
    .replaceAll('http://localhost:5174', origin) : source;
}

if (!fs.existsSync(DIST_DIR)) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
}

console.log('[ApplyPilot Extension Build] Starting compilation using Node v24...');

function transpileFile(srcPath) {
  const code = fs.readFileSync(srcPath, 'utf8');
  // Strip TS types
  const js = stripTypeScriptTypes(code);
  return js;
}

const posting = transpileFile(path.join(SRC_DIR, 'posting.ts')).replace(/export\s+/g, '');
// 1. Build dist/background.js
try {
  const bgTs = path.join(SRC_DIR, 'background', 'service-worker.ts');
  const resumeVersionTs = path.join(SRC_DIR, 'resume-version.ts');
  const resumeVersionJs = transpileFile(resumeVersionTs)
    .replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '')
    .replace(/export\s+/g, '');
  let bgJs = transpileFile(bgTs);
  // Clean type imports
  bgJs = bgJs.replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '');
  fs.writeFileSync(path.join(DIST_DIR, 'background.js'), target(`${resumeVersionJs}\n${bgJs}`), 'utf8');
  console.log('✓ Compiled dist/background.js');
} catch (e) {
  console.error('Error building background.js:', e);
  process.exit(1);
}

// 2. Build dist/popup.js
try {
  const popupTs = path.join(SRC_DIR, 'popup', 'popup.ts');
  const workflowTs = path.join(SRC_DIR, 'popup', 'workflow.ts');
  const workflowJs = transpileFile(workflowTs)
    .replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '')
    .replace(/export\s+/g, '');
  let popupJs = transpileFile(popupTs);
  popupJs = popupJs.replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '');
  fs.writeFileSync(path.join(DIST_DIR, 'popup.js'), target(`${posting}\n${workflowJs}\n${popupJs}`), 'utf8');
  console.log('✓ Compiled dist/popup.js');
} catch (e) {
  console.error('Error building popup.js:', e);
  process.exit(1);
}

// 3. Build dist/content.js (bundled content script with detector, field-mapper, autofill)
try {
  const detectorTs = path.join(SRC_DIR, 'content', 'detector.ts');
  const mapperTs = path.join(SRC_DIR, 'content', 'field-mapper.ts');
  const autofillTs = path.join(SRC_DIR, 'content', 'autofill.ts');

  let detectorJs = transpileFile(detectorTs).replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '').replace(/export\s+/g, '');
  let mapperJs = transpileFile(mapperTs).replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '').replace(/export\s+/g, '');
  let autofillJs = transpileFile(autofillTs).replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '').replace(/export\s+/g, '');

  const bundledContent = `// ApplyPilot Chrome Content Script (Manifest V3 Bundle)
(function() {
  'use strict';

  ${posting}
  // --- DETECTOR MODULE ---
  ${detectorJs}

  // --- FIELD MAPPER MODULE ---
  ${mapperJs}

  // --- AUTOFILL ENGINE ---
  ${autofillJs}

})();
`;

  fs.writeFileSync(path.join(DIST_DIR, 'content.js'), bundledContent, 'utf8');
  console.log('✓ Compiled and bundled dist/content.js');
} catch (e) {
  console.error('Error building content.js:', e);
  process.exit(1);
}

console.log('[ApplyPilot Extension Build] Build completed successfully.');
