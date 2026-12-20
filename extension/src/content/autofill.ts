import { detectAtsForm } from './detector';
import { mapCandidateFieldsToForm } from './field-mapper';
import { CandidateProfile, ApplicationBundleData, AutofillResult, MappedFieldAssignment } from '../types';
import { samePostingScope, supportedUrl } from '../posting';

export function executeAutofill(
  profile: CandidateProfile,
  bundle?: ApplicationBundleData,
  rootDoc: Document = document,
  options: { confirmLegalAnswers?: boolean } = {}
): AutofillResult {
  const detected = detectAtsForm(rootDoc);
  if (!detected.isApplicationPage) {
    return {
      filledCount: 0,
      uncertainCount: 0,
      labels: [],
      resumeFieldDetected: false,
      hasAmbiguousFields: false,
      unsupportedCount: 0
    };
  }

  const assignments = mapCandidateFieldsToForm(detected.detectedFields, profile, bundle, options);
  const filledLabels: string[] = [];
  let uncertainCount = 0;

  for (const item of assignments) {
    if (hasUserValue(item.element)) continue;
    const success = applyValueToElement(item);
    if (success) {
      filledLabels.push(item.fieldLabel);
      if (item.confidence === 'UNCERTAIN') {
        uncertainCount++;
      }
    }
  }

  const detectedCount = Object.keys(detected.detectedFields).length;
  const unsupportedCount = Math.max(0, detectedCount - filledLabels.length);

  return {
    filledCount: filledLabels.length,
    uncertainCount,
    labels: filledLabels,
    resumeFieldDetected: detected.hasResumeUpload,
    hasAmbiguousFields: uncertainCount > 0,
    unsupportedCount
  };
}

function hasUserValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  if (element instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(element.type)) {
    return element.checked || (element.type === 'file' && element.files != null && element.files.length > 0);
  }
  if (element instanceof HTMLSelectElement) {
    const selected = element.selectedOptions[0];
    return Boolean(element.value && selected && !/^(choose|select|--)/i.test(selected.text.trim()));
  }
  return Boolean(element.value.trim());
}

export function applyValueToElement(item: MappedFieldAssignment): boolean {
  const el = item.element;
  if (hasUserValue(el)) return false;
  const isHigh = item.confidence === 'HIGH';

  // 1. Text Inputs and Textareas
  if (el instanceof HTMLInputElement && ['text', 'email', 'tel', 'url', 'number', 'date'].includes(el.type)) {
    setValueWithReactSupport(el, String(item.value));
    applyVisualFeedback(el, isHigh, item.fieldLabel);
    return true;
  }

  if (el instanceof HTMLTextAreaElement) {
    setValueWithReactSupport(el, String(item.value));
    applyVisualFeedback(el, isHigh, item.fieldLabel);
    return true;
  }

  // 2. Select Dropdowns
  if (el instanceof HTMLSelectElement) {
    const target = String(item.value).trim().toLowerCase();
    const matches = Array.from(el.options).flatMap((option, index) => {
      if (option.disabled || !option.value.trim()) return [];
      const label = option.text.trim().toLowerCase();
      const value = option.value.trim().toLowerCase();
      const match = typeof item.value === 'boolean'
        ? booleanChoice(label) === item.value
        : label === target || value === target;
      return match ? [index] : [];
    });
    // Ambiguous choices require the candidate's review.
    if (matches.length === 1) {
      el.selectedIndex = matches[0];
      el.dispatchEvent(new Event('change', { bubbles: true }));
      applyVisualFeedback(el, isHigh, item.fieldLabel);
      return true;
    }
  }

  // 3. Radio Buttons
  if (el instanceof HTMLInputElement && el.type === 'radio') {
    if (!el.name) return false;
    const form = el.form || el.ownerDocument;
    const group = Array.from(form.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(r=>r.name===el.name);
    if (group.some(r=>r.checked)) return false;
    const matches = group.filter(r => {
      if (r.disabled || r.closest('[hidden],[aria-hidden="true"]')) return false;
      const label = (r.getAttribute('aria-label') || r.labels?.[0]?.textContent || r.value).trim().toLowerCase();
      return typeof item.value === 'boolean' ? booleanChoice(label) === item.value : label === item.value.trim().toLowerCase();
    });
    if (matches.length !== 1) return false;
    matches[0].checked = true;
    matches[0].dispatchEvent(new Event('change', { bubbles: true }));
    applyVisualFeedback(matches[0],isHigh,item.fieldLabel);
    return true;
  }

  // 4. Checkboxes
  if (el instanceof HTMLInputElement && el.type === 'checkbox') {
    if (typeof item.value !== 'boolean') return false;
    el.checked = item.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    applyVisualFeedback(el, isHigh, item.fieldLabel);
    return true;
  }

  return false;
}

function booleanChoice(label: string): boolean | null {
  const normalized = label.trim().toLowerCase();
  if (/^(yes|true)(\s*[,.:;]|$)/.test(normalized)) return true;
  if (/^(no|false)(\s*[,.:;]|$)/.test(normalized)) return false;
  return null;
}

function setValueWithReactSupport(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  element.focus();

  // Try prototype setter to notify React's synthetic event tracker
  const prototype = element instanceof HTMLInputElement ? window.HTMLInputElement.prototype : window.HTMLTextAreaElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.blur();
}

function applyVisualFeedback(element: HTMLElement, isHighConfidence: boolean, fieldLabel: string) {
  if (isHighConfidence) {
    element.style.outline = '2px solid #22c55e';
    element.style.backgroundColor = '#f0fdf4';
  } else {
    element.style.outline = '2px solid #eab308';
    element.style.backgroundColor = '#fefce8';
  }
  element.style.transition = 'outline 0.3s ease, background-color 0.3s ease';
  element.setAttribute('data-applypilot-filled', isHighConfidence ? 'matched-review' : 'uncertain-review');
  element.setAttribute('title', `ApplyPilot: ${fieldLabel} (${isHighConfidence ? 'Mapped from saved profile — review' : 'Needs candidate review'})`);
}

function challengeVisible(): boolean {
  const selectors = 'input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha" i],iframe[title*="captcha" i],[id*="captcha" i],[data-sitekey]';
  return Array.from(document.querySelectorAll(selectors)).some(el => el.getClientRects().length > 0)
    || /verify (that )?you are human|complete the captcha|enter (your|the) (verification|security) code/i.test(document.body.innerText);
}

export function submissionConfirmed(doc: Document): boolean {
  const visible = (el: Element) => Boolean(el.getClientRects().length);
  if (Array.from(doc.querySelectorAll('form input,form textarea,form select')).some(visible)) return false;
  return Array.from(doc.querySelectorAll('h1,h2,[role=status],[role=alert]')).filter(visible)
    .some(el => /^(thank you for (applying|your application)|your application (has been|was) (submitted|received)|application (submitted|received))[.!]?$/i.test(el.textContent?.trim() ?? ''));
}

function requiredCount(): number {
  return Array.from(document.querySelectorAll<HTMLInputElement>('input:required,select:required,textarea:required'))
    .filter(el=>el.getClientRects().length && !el.disabled && !el.validity.valid).length;
}

// Chrome content script listener
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const blocked = challengeVisible();
    const confirmed = !blocked && submissionConfirmed(document);
    const d = detectAtsForm();
    const detected = d.isApplicationPage && d.ats !== 'generic' && !blocked && !confirmed &&
      !!supportedUrl(location.href) && Object.keys(d.detectedFields).length>0;
    if (msg.type !== 'DETECT_PAGE' && (!detected || !samePostingScope(msg.jobUrl ?? msg.bundle?.jobUrl, location.href))) {
      sendResponse({success:false,error:'Check the exact employer posting and complete any verification prompts before continuing.'});
      return false;
    }
    if (msg.type === 'ATTACH_APPROVED_RESUME') {
      verifyAttachment(msg).then(sendResponse).catch(()=>
        sendResponse({ success: false, error: 'The employer form did not confirm the resume. Review the selected file manually.' }));
      return true;
    }
    if (msg.type === 'DETECT_PAGE') {
      sendResponse({
        detected, blocked, confirmed, url:supportedUrl(location.href),
        ats: d.ats,
        jobTitle: d.jobTitle,
        company: d.companyName,
        fieldsCount: Object.keys(d.detectedFields).length,
        hasResumeUpload: d.hasResumeUpload
      });
      return true;
    }

    if (msg.type === 'TRIGGER_AUTOFILL') {
      const res = executeAutofill(msg.profile, msg.bundle, document, { confirmLegalAnswers: false });
      sendResponse({
        success: true,
        filledCount: res.filledCount,
        missing: requiredCount(),
        uncertainCount: res.uncertainCount,
        fields: res.labels,
        hasResumeUpload: res.resumeFieldDetected,
        unsupportedCount: res.unsupportedCount
      });
      return true;
    }
  });
}

function resumeInput(): HTMLInputElement | undefined {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
  const matches = inputs.filter(el => {
    const label = [el.name,el.id,el.getAttribute('aria-label'),...Array.from(el.labels ?? []).map(l=>l.textContent)].join(' ');
    return !el.disabled && /resume|\bcv\b|curriculum vitae/i.test(label.replaceAll('_',' ')) &&
      !/cover[-_ ]?letter|transcript|certificate/i.test(label);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

async function verifyAttachment(msg: {bytesBase64:string; mimeType:string; filename:string; version:number}) {
  const input=resumeInput();
  const result=attachApprovedResume(msg);
  if (!result.success) return result;
  const file=input?.files?.[0];
  if (!file) return {success:false,error:'Check the employer portal to verify your upload.'};
  const original=Uint8Array.from(atob(msg.bytesBase64),c=>c.charCodeAt(0));
  const hashes=await Promise.all([crypto.subtle.digest('SHA-256',original),crypto.subtle.digest('SHA-256',await file.arrayBuffer())]);
  if (input?.files?.[0]!==file || !new Uint8Array(hashes[0]).every((b,i)=>b===new Uint8Array(hashes[1])[i]))
    return {success:false,error:'The selected file changed. Review your attachment manually.'};
  return result;
}

export function attachApprovedResume(msg: { bytes?: ArrayBuffer; bytesBase64?: string; filename?: string; mimeType?: string; version?: number }): { success: boolean; filename?: string; version?: number; error?: string } {
  let bytes: Uint8Array;
  try {
    if (msg.bytes instanceof ArrayBuffer) bytes = new Uint8Array(msg.bytes);
    else if (typeof msg.bytesBase64 === 'string' && msg.bytesBase64.length <= Math.ceil(15 * 1024 * 1024 / 3) * 4) {
      const binary = atob(msg.bytesBase64);
      bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    } else throw new Error('Invalid resume payload');
  } catch {
    return { success: false, error: 'The selected resume file could not be verified. Attach it manually.' };
  }
  if (!bytes.byteLength || bytes.byteLength > 15 * 1024 * 1024 || !Number.isInteger(msg.version)) {
    return { success: false, error: 'The selected resume file could not be verified. Attach it manually.' };
  }
  if (!['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(msg.mimeType || '')) {
    return { success: false, error: 'Only verified PDF and DOCX resume versions can be attached.' };
  }
  const input = resumeInput();
  if (!input) return { success:false, error:'No unique resume upload control. Attach the file manually.' };
  const formats=input.accept.split(',').map(f=>f.trim().toLowerCase()).filter(Boolean);
  if (formats.length && !formats.some(f=>f==='*/*' || f===msg.mimeType || f===(msg.mimeType==='application/pdf'?'.pdf':'.docx')))
    return {success:false,error:'The approved document type is not accepted by this upload control.'};
  if (input.files?.length) return { success: false, error: 'A file is already selected. ApplyPilot preserved it; review or replace it manually.' };
  const filename = String(msg.filename || `resume-v${msg.version}.${msg.mimeType === 'application/pdf' ? 'pdf' : 'docx'}`).replace(/[\\/\r\n"]/g, '_').slice(0, 120);
  try {
    const fileBytes = bytes.slice().buffer as ArrayBuffer;
    const file = new File([fileBytes], filename, { type: msg.mimeType });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const attached = input.files?.length === 1 && input.files[0].name === filename && input.files[0].size === bytes.byteLength;
    return attached ? { success: true, filename, version: msg.version } : { success: false, error: 'The portal did not confirm the selected resume. Attach it manually.' };
  } catch {
    return { success: false, error: 'This portal does not permit programmatic file attachment. Attach the approved version manually.' };
  }
}
