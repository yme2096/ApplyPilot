import { readFile, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
const posting = await readFile(new URL('../extension/src/posting.ts', import.meta.url),'utf8')
await writeFile(new URL('./posting.mjs',import.meta.url),stripTypeScriptTypes(posting,{mode:'transform'}))
// Reuse the extension's tested form detection and mapping code.
const source = await readFile(new URL('../extension/cloud/dist/content.js', import.meta.url), 'utf8')
const safeSource = source.replace(/if \(typeof chrome !== 'undefined' && chrome\.runtime\?\.onMessage\)/g, 'if (false)')
const end = safeSource.lastIndexOf('})();')
if (end < 0) throw new Error('Unexpected extension bundle')
const bridge = safeSource.slice(0, end) +
  '\nwindow.applyPilotInspect = () => { const d = detectAtsForm(document); return {ats:d.ats, detected:d.isApplicationPage, fields:Object.keys(d.detectedFields).length, hasResume:d.hasResumeUpload}; };\n' +
  '\nwindow.applyPilotReviewFill = (profile, bundle) => { const d = detectAtsForm(document); ' +
  'if (!d.isApplicationPage || d.ats === "generic" || !document.querySelector("input[type=email],input[name*=email i],input[type=file]")) return { detected:false }; ' +
  'const r = executeAutofill(profile, bundle, document, {confirmLegalAnswers:false}); ' +
  'return {detected:true, filled:r.filledCount, uncertain:r.uncertainCount, unsupported:r.unsupportedCount}; };\n' +
  safeSource.slice(end)
await writeFile(new URL('./form-mapper.js', import.meta.url), bridge.replace(/[ \t]+$/gm, ''))
