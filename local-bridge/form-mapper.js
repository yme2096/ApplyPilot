// ApplyPilot Chrome Content Script (Manifest V3 Bundle)
(function() {
  'use strict';

  // Only allow a public posting. Never send profile data to a search page or tracking link.
function supportedUrl(value                    )                {
  try {
    const url = new URL(value ?? '');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        /%(?:2f|5c|00)/i.test(url.pathname)) return null;
    const host = url.hostname;
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
      const match = url.pathname.match(/^\/[^/]+\/jobs\/(\d+)(?:\/|$)/);
      if (!match || url.searchParams.getAll('gh_jid').some(id => id !== match[1])) return null;
    } else if (['jobs.lever.co','jobs.ashbyhq.com','jobs.smartrecruiters.com'].includes(host)) {
      if (parts.length < 2 || /^(jobs|search|careers)$/i.test(parts[1])) return null;
    } else if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.myworkdayjobs\.com$/.test(host) ||
               !/\/job\/[^/]+/i.test(url.pathname)) return null;
    url.hash = '';
    url.search = '';
    return url.href;
  } catch { return null; }
}

function samePostingScope(original                    , current                    )          {
  const a = supportedUrl(original), b = supportedUrl(current);
  if (!a || !b) return false;
  const canonical = (value        ) => {
    const url = new URL(value);
    if (url.hostname === 'boards.greenhouse.io') url.hostname = 'job-boards.greenhouse.io';
    return url.origin + url.pathname.replace(/\/(apply|application)\/?$/i,'').replace(/\/$/,'');
  };
  const base = canonical(a), candidate = canonical(b);
  return candidate === base || candidate.startsWith(base + '/');
}

  // --- DETECTOR MODULE ---


function detectAtsForm(rootDoc           = document)               {
  const url = (typeof window !== 'undefined' ? window.location.href : '').toLowerCase();

  // 1. Greenhouse Detection
  if (url.includes('greenhouse.io') || rootDoc.querySelector('form#application_form, #apply_app, [id*="job_application"]')) {
    const form = rootDoc.querySelector                 ('form#application_form, form[action*="greenhouse"], form');
    const catalog = catalogFields(form || rootDoc.body);
    const resumeEl = rootDoc.querySelector                  ('#resume_file, input[type="file"][name*="resume" i], input[type="file"]');

    return {
      ats: 'greenhouse',
      formElement: form,
      detectedFields: catalog,
      isApplicationPage: Boolean(form || rootDoc.querySelector('#first_name, #last_name, #email')),
      hasResumeUpload: Boolean(resumeEl),
      resumeInputElement: resumeEl,
      jobTitle: rootDoc.querySelector('.app-title, h1.job-title, h1')?.textContent?.trim(),
      companyName: rootDoc.querySelector('.company-name, .logo-container img')?.textContent?.trim()
    };
  }

  // 2. Lever Detection
  if (url.includes('lever.co') || rootDoc.querySelector('form#application-form, .posting-page, .application-form')) {
    const form = rootDoc.querySelector                 ('form#application-form, form[action*="lever.co"], form');
    const catalog = catalogFields(form || rootDoc.body);
    const resumeEl = rootDoc.querySelector                  ('input[type="file"][name="resume"], input[type="file"]');

    return {
      ats: 'lever',
      formElement: form,
      detectedFields: catalog,
      isApplicationPage: Boolean(form || rootDoc.querySelector('input[name="name"], input[name="email"]')),
      hasResumeUpload: Boolean(resumeEl),
      resumeInputElement: resumeEl,
      jobTitle: rootDoc.querySelector('.posting-headline h2, h2')?.textContent?.trim(),
      companyName: rootDoc.querySelector('.main-header-logo img')?.getAttribute('alt') || 'Employer'
    };
  }

  // 3. Ashby Detection
  if (url.includes('ashbyhq.com') || rootDoc.querySelector('[data-test="application-form"], .ashby-application-form')) {
    const form = rootDoc.querySelector                 ('form[data-test="application-form"], form');
    const catalog = catalogFields(form || rootDoc.body);
    const resumeEl = rootDoc.querySelector                  ('input[type="file"]');

    return {
      ats: 'ashby',
      formElement: form,
      detectedFields: catalog,
      isApplicationPage: true,
      hasResumeUpload: Boolean(resumeEl),
      resumeInputElement: resumeEl,
      jobTitle: rootDoc.querySelector('h1')?.textContent?.trim()
    };
  }

  // 4. Workday Detection
  if (url.includes('myworkdayjobs.com') || rootDoc.querySelector('[data-automation-id="applyFlow"]')) {
    const form = rootDoc.querySelector                 ('form, [data-automation-id="applyFlow"]');
    const catalog = catalogFields(form || rootDoc.body);
    const resumeEl = rootDoc.querySelector                  ('input[type="file"]');

    return {
      ats: 'workday',
      formElement: form                   ,
      detectedFields: catalog,
      isApplicationPage: true,
      hasResumeUpload: Boolean(resumeEl),
      resumeInputElement: resumeEl,
      jobTitle: rootDoc.querySelector('[data-automation-id="jobPostingHeader"]')?.textContent?.trim()
    };
  }

  // SmartRecruiters application pages use standard labelled controls.
  if (url.includes('jobs.smartrecruiters.com') || rootDoc.querySelector('[data-test="application-form-smartrecruiters"]')) {
    const form = rootDoc.querySelector                 ('form');
    const catalog = catalogFields(form || rootDoc.body);
    const resumeEl = rootDoc.querySelector                  ('input[type="file"]');
    return {
      ats: 'smartrecruiters', formElement: form, detectedFields: catalog,
      isApplicationPage: Boolean(form && (form.querySelector('input[type="email"], input[name*="email" i], input[type="file"]'))),
      hasResumeUpload: Boolean(resumeEl), resumeInputElement: resumeEl,
      jobTitle: rootDoc.querySelector('h1')?.textContent?.trim()
    };
  }
  // 5. Generic Form Heuristic
  const genericForm = rootDoc.querySelector                 ('form');
  const catalog = catalogFields(genericForm || rootDoc.body);
  const resumeEl = rootDoc.querySelector                  ('input[type="file"]');
  const hasJobInputs = Boolean(
    rootDoc.querySelector('input[type="email"], input[name*="resume" i], input[type="file"]')
  );

  return {
    ats: 'generic',
    formElement: genericForm,
    detectedFields: catalog,
    isApplicationPage: hasJobInputs,
    hasResumeUpload: Boolean(resumeEl),
    resumeInputElement: resumeEl,
    jobTitle: rootDoc.querySelector('h1, h2')?.textContent?.trim()
  };
}

function catalogFields(container             )                                    {
  const fields                                    = {};
  const inputs = container.querySelectorAll                                                            (
    'input, textarea, select'
  );

  inputs.forEach((input) => {
    // Exclude hidden, password, submit, button, search, or disabled fields
    const type = (input.getAttribute('type') || input.tagName.toLowerCase()).toLowerCase();
    if (['hidden', 'password', 'submit', 'button', 'reset', 'search'].includes(type)) {
      return;
    }
    if (input.disabled || ('readOnly' in input && input.readOnly) || input.closest('[hidden],[inert],[aria-hidden="true"]') ||
        input.matches(':disabled') || (typeof input.checkVisibility === 'function' && !input.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}))) {
      return;
    }

    const name = (input.getAttribute('name') || '').trim();
    const id = (input.getAttribute('id') || '').trim();
    const placeholder = (input.getAttribute('placeholder') || '').trim();
    const ariaLabel = (input.getAttribute('aria-label') || '').trim();
    const resolvedLabel = resolveLabelText(input);

    const compoundKey = [resolvedLabel, name, id, placeholder, ariaLabel]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (!compoundKey) return;

    let optionsList                                                    ;
    if (input instanceof HTMLSelectElement) {
      optionsList = Array.from(input.options).map((opt) => ({
        value: opt.value,
        text: opt.text.trim()
      }));
    }

    // Key by unique identifier or position
    const fieldId = id || name || `field_${Object.keys(fields).length}`;
    fields[fieldId] = {
      element: input,
      tag: input.tagName.toLowerCase(),
      type,
      resolvedLabel,
      name,
      id,
      placeholder,
      ariaLabel,
      options: optionsList
    };
  });

  return fields;
}

function resolveLabelText(element             )         {
  if (element instanceof HTMLInputElement && element.type === 'radio') {
    const legend=element.closest('fieldset')?.querySelector('legend');
    if (legend?.textContent) return cleanLabel(legend.textContent);
  }
  // 1. Label by 'for' attribute matching element id
  if (element.id && typeof document !== 'undefined') {
    const labelFor = Array.from(element.ownerDocument.querySelectorAll('label')).find((label) => label.htmlFor === element.id);
    if (labelFor && labelFor.textContent) {
      return cleanLabel(labelFor.textContent);
    }
  }

  // 2. Parent label tag enclosing element
  const parentLabel = element.closest('label');
  if (parentLabel && parentLabel.textContent) {
    return cleanLabel(parentLabel.textContent);
  }

  // 3. aria-labelledby
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy && typeof document !== 'undefined') {
    const labelEl = element.ownerDocument.getElementById(labelledBy);
    if (labelEl && labelEl.textContent) {
      return cleanLabel(labelEl.textContent);
    }
  }

  // 4. aria-label
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) {
    return cleanLabel(ariaLabel);
  }

  // 5. Preceding sibling or parent container label (e.g. .field-label, dt, legend)
  const container = element.closest('.field, .form-group, .input-group, div, fieldset');
  if (container) {
    const label = container.querySelectorAll('input,textarea,select').length === 1
      ? container.querySelector('label, .field-label, legend, dt') : null;
    if (label && label.textContent) {
      return cleanLabel(label.textContent);
    }
  }

  // 6. Placeholder
  const placeholder = element.getAttribute('placeholder');
  if (placeholder) {
    return cleanLabel(placeholder);
  }

  return '';
}

function cleanLabel(text        )         {
  return text
    .replace(/[*:\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


  // --- FIELD MAPPER MODULE ---


const sensitive = /\b(work authori[sz]ation|authori[sz]ed to work|legally authori[sz]ed|right to work|sponsorship|sponsor|citizenship|visa|criminal history|background check|terms and conditions|attest|certify|declaration|agree|consent|acknowledge|signature|disability|gender|ethnicity|race|veteran|privacy policy|age|nationality)\b/i;
function fieldText(field                   )         {
  return [field.resolvedLabel,field.name,field.id,field.placeholder,field.ariaLabel].filter(Boolean).join(' ').replace(/[_-]/g,' ').toLowerCase();
}

function mapCandidateFieldsToForm(
  detectedFields                                   ,
  profile                  ,
  bundle                        ,
  options                                    = {}
)                          {
  const assignments                          = [];
  const assignedElements = new Set             ();

  const nameParts = (profile.fullName || '').trim().split(/\s+/);
  const firstName = profile.firstName || nameParts[0] || '';
  const lastName = profile.lastName || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '');

  // Retrieve primary education and experience if available
  const primaryEdu = profile.education && profile.education.length > 0 ? profile.education[0] : null;
  const primaryExp = profile.experience && profile.experience.length > 0 ? profile.experience[0] : null;

  // Rule definitions with strict disambiguation







  const rules              = [
    // 1. First Name
    {
      target: 'First Name',
      aliases: ['first name', 'given name', 'first_name', 'firstname', 'fname'],
      negativeAliases: ['last', 'sur', 'family', 'middle'],
      getValue: () => firstName
    },
    // 2. Last Name
    {
      target: 'Last Name',
      aliases: ['last name', 'surname', 'family name', 'last_name', 'lastname', 'lname'],
      negativeAliases: ['first', 'given', 'middle'],
      getValue: () => lastName
    },
    // 3. Full Name
    {
      target: 'Full Name',
      aliases: ['full name', 'complete name', 'candidate name', 'your name', 'fullname', 'name'],
      negativeAliases: ['first', 'last', 'sur', 'family', 'company', 'school', 'user'],
      getValue: () => profile.fullName
    },
    // 4. Email
    {
      target: 'Email',
      aliases: ['email', 'email address', 'e-mail', 'electronic mail'],
      negativeAliases: ['confirm', 'verify'],
      getValue: () => profile.email || ''
    },
    // 5. Phone
    {
      target: 'Phone',
      aliases: ['phone', 'mobile', 'telephone', 'phone number', 'cell', 'contact number'],
      negativeAliases: ['emergency'],
      getValue: () => profile.phone
    },
    // 6. Location / Address
    {
      target: 'Location',
      aliases: ['location', 'city', 'current location', 'address', 'residence', 'candidate location'],
      negativeAliases: ['school', 'company', 'previous'],
      getValue: () => profile.location
    },
    // 7. LinkedIn Profile
    {
      target: 'LinkedIn Profile',
      aliases: ['linkedin', 'linkedin profile', 'linkedin url', 'linked in'],
      getValue: () => profile.linkedinUrl || ''
    },
    // 8. GitHub Profile
    {
      target: 'GitHub Profile',
      aliases: ['github', 'github url', 'github profile', 'git repository'],
      getValue: () => profile.githubUrl || ''
    },
    // 9. Portfolio / Website
    {
      target: 'Portfolio URL',
      aliases: ['portfolio', 'website', 'personal website', 'blog', 'homepage', 'url'],
      negativeAliases: ['linkedin', 'github'],
      getValue: () => profile.portfolioUrl || ''
    },
    // 10. Education: School / Institution
    {
      target: 'School / Institution',
      aliases: ['school', 'university', 'college', 'institution', 'education institution'],
      getValue: () => primaryEdu?.institution || ''
    },
    // 11. Education: Degree
    {
      target: 'Degree',
      aliases: ['degree', 'education level', 'degree level'],
      getValue: () => primaryEdu?.degree || ''
    },
    // 12. Education: Major / Field of Study
    {
      target: 'Field of Study',
      aliases: ['major', 'field of study', 'discipline', 'subject', 'area of study'],
      getValue: () => primaryEdu?.fieldOfStudy || ''
    },
    // 13. Graduation Year
    {
      target: 'Graduation Year',
      aliases: ['graduation year', 'grad year', 'completion year', 'year of graduation', 'graduation date'],
      getValue: () => {
        const yr = primaryEdu?.graduationYear || profile.graduationYear;
        return yr ? String(yr) : null;
      }
    },
    // 14. Work Experience: Current / Most Recent Employer
    {
      target: 'Current / Recent Company',
      aliases: ['current company', 'current employer', 'most recent company', 'employer'],
      getValue: () => primaryExp?.company || ''
    },
    // 15. Work Experience: Job Title
    {
      target: 'Job Title / Role',
      aliases: ['current title', 'job title', 'current role', 'recent title'],
      getValue: () => primaryExp?.title || ''
    },
    // 16. Skills Summary
    {
      target: 'Key Skills',
      aliases: ['skills', 'key skills', 'technical skills', 'technologies', 'proficiencies'],
      getValue: () => (profile.skills && profile.skills.length > 0 ? profile.skills.join(', ') : '')
    },
    // 17. Work Authorization (Legally authorized to work)
    {
      target: 'Work Authorization',
      aliases: ['legally authorized', 'authorized to work', 'legal right to work', 'work authorization'],
      negativeAliases: ['sponsorship', 'sponsor', 'require sponsorship', 'future'],
      getValue: () => profile.legallyAuthorized ?? null
    },
    // 18. Sponsorship Required (Require sponsorship now or in future)
    {
      target: 'Visa Sponsorship',
      aliases: ['require sponsorship', 'future sponsorship', 'visa sponsorship', 'need sponsorship'],
      getValue: () => profile.requiresSponsorship ?? null
    },
    // 19. Notice Period / Start Date
    {
      target: 'Notice Period',
      aliases: ['notice period', 'how soon can you start', 'start date', 'availability', 'earliest start'],
      getValue: () => profile.noticePeriod || ''
    },
    // 20. Salary Expectations
    {
      target: 'Salary Expectations',
      aliases: ['salary expectations', 'desired salary', 'expected compensation', 'salary requirement'],
      getValue: () => profile.salaryPreference || ''
    }
  ];

  // Evaluate each detected field against rules
  for (const [, field] of Object.entries(detectedFields)) {
    if (assignedElements.has(field.element)) continue;

    const queryKey = fieldText(field);
    const legalOrWorkAuthorization = sensitive.test(queryKey);
    if (legalOrWorkAuthorization && !options.confirmLegalAnswers) continue;
    if (/\b(reference|referrer|referral|emergency|manager|guardian|parent|supervisor|recruiter|former name|previous name|preferred name|middle name)\b/.test(queryKey)) continue;
    // Screening questions require an exact saved answer, even if a skill or contact word occurs in them.
    if (!legalOrWorkAuthorization && (field.resolvedLabel.includes('?') || /^(please (describe|explain)|why|how|what|when|where|are you|do you|can you|will you|tell us)\b/i.test(field.resolvedLabel))) continue;

    // Check specific rules first
    for (const rule of rules) {
      if (assignedElements.has(field.element)) break;

      const hasNegative = rule.negativeAliases?.some((neg) => queryKey.includes(neg));
      if (hasNegative) continue;

      const matches = rule.aliases.some((alias) =>
        alias === 'name' || alias === 'url'
          ? [field.resolvedLabel || field.name || field.id].some(v => v.trim().toLowerCase() === alias)
          : queryKey.includes(alias));
      if (matches) {
        const val = rule.getValue();
        if (val !== null && val !== undefined && val !== '') {
          assignments.push({
            element: field.element       ,
            value: val,
            fieldLabel: rule.target,
            confidence: legalOrWorkAuthorization ? 'UNCERTAIN' : (isHighConfidence(field, rule.aliases) ? 'HIGH' : 'UNCERTAIN'),
            requiresCandidateConfirmation: legalOrWorkAuthorization,
            matchReason: `Matched rule for ${rule.target}`
          });
          assignedElements.add(field.element);
          break;
        }
      }
    }
  }

  // Next, map bundle custom screening Q&A
  if (bundle?.applicationAnswers && bundle.applicationAnswers.length > 0) {
    for (const qa of bundle.applicationAnswers) {
      if (!qa.question || !qa.answer) continue;
      const sensitiveQuestion = sensitive.test(qa.question);
      if (sensitiveQuestion && !options.confirmLegalAnswers) continue;
      for (const [, field] of Object.entries(detectedFields)) {
        if (assignedElements.has(field.element) || (!options.confirmLegalAnswers && sensitive.test(fieldText(field)))) continue;
        const normalizeQuestion = (value        ) => value.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
        const question = normalizeQuestion(qa.question);
        const labels = [field.resolvedLabel, field.ariaLabel].filter(Boolean).map(normalizeQuestion);
        if (question && labels.includes(question)) {
          assignments.push({
            element: field.element       ,
            value: qa.answer,
            fieldLabel: `Screening: ${qa.question}`,
            confidence: sensitiveQuestion ? 'UNCERTAIN' : 'HIGH',
            requiresCandidateConfirmation: sensitiveQuestion,
            matchReason: `Matched the complete screening question`
          });
          assignedElements.add(field.element);
          break;
        }
      }
    }
  }

  // Cover letter mapping to textarea
  if (bundle?.coverLetterText) {
    for (const [, field] of Object.entries(detectedFields)) {
      if (assignedElements.has(field.element)) continue;
      if (field.tag !== 'textarea' || sensitive.test(fieldText(field))) continue;

      const queryKey = [field.resolvedLabel, field.name, field.id, field.placeholder]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (queryKey.includes('cover letter') || queryKey.includes('cover_letter')) {
        assignments.push({
          element: field.element       ,
          value: bundle.coverLetterText,
          fieldLabel: 'Cover Letter',
          confidence: 'HIGH',
          matchReason: 'Target textarea for cover letter / additional comments'
        });
        assignedElements.add(field.element);
        break;
      }
    }
  }

  return assignments;
}

function isHighConfidence(field                   , aliases          )          {
  const directName = (field.name + ' ' + field.id).toLowerCase();
  const label = field.resolvedLabel.toLowerCase();

  return aliases.some((a) => directName.includes(a) || label === a || label.startsWith(a));
}


  // --- AUTOFILL ENGINE ---





function executeAutofill(
  profile                  ,
  bundle                        ,
  rootDoc           = document,
  options                                    = {}
)                 {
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
  const filledLabels           = [];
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

function hasUserValue(element                                                            )          {
  if (element instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(element.type)) {
    return element.checked || (element.type === 'file' && element.files != null && element.files.length > 0);
  }
  if (element instanceof HTMLSelectElement) {
    const selected = element.selectedOptions[0];
    return Boolean(element.value && selected && !/^(choose|select|--)/i.test(selected.text.trim()));
  }
  return Boolean(element.value.trim());
}

function applyValueToElement(item                       )          {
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
    const group = Array.from(form.querySelectorAll                  ('input[type="radio"]')).filter(r=>r.name===el.name);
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

function booleanChoice(label        )                 {
  const normalized = label.trim().toLowerCase();
  if (/^(yes|true)(\s*[,.:;]|$)/.test(normalized)) return true;
  if (/^(no|false)(\s*[,.:;]|$)/.test(normalized)) return false;
  return null;
}

function setValueWithReactSupport(element                                        , value        ) {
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

function applyVisualFeedback(element             , isHighConfidence         , fieldLabel        ) {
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

function challengeVisible()          {
  const selectors = 'input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha" i],iframe[title*="captcha" i],[id*="captcha" i],[data-sitekey]';
  return Array.from(document.querySelectorAll(selectors)).some(el => el.getClientRects().length > 0)
    || /verify (that )?you are human|complete the captcha|enter (your|the) (verification|security) code/i.test(document.body.innerText);
}

function submissionConfirmed(doc          )          {
  const visible = (el         ) => Boolean(el.getClientRects().length);
  if (Array.from(doc.querySelectorAll('form input,form textarea,form select')).some(visible)) return false;
  return Array.from(doc.querySelectorAll('h1,h2,[role=status],[role=alert]')).filter(visible)
    .some(el => /^(thank you for (applying|your application)|your application (has been|was) (submitted|received)|application (submitted|received))[.!]?$/i.test(el.textContent?.trim() ?? ''));
}

function requiredCount()         {
  return Array.from(document.querySelectorAll                  ('input:required,select:required,textarea:required'))
    .filter(el=>el.getClientRects().length && !el.disabled && !el.validity.valid).length;
}

// Chrome content script listener
if (false) {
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

function resumeInput()                               {
  const inputs = Array.from(document.querySelectorAll                  ('input[type="file"]'));
  const matches = inputs.filter(el => {
    const label = [el.name,el.id,el.getAttribute('aria-label'),...Array.from(el.labels ?? []).map(l=>l.textContent)].join(' ');
    return !el.disabled && /resume|\bcv\b|curriculum vitae/i.test(label.replaceAll('_',' ')) &&
      !/cover[-_ ]?letter|transcript|certificate/i.test(label);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

async function verifyAttachment(msg                                                                        ) {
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

function attachApprovedResume(msg                                                                                                       )                                                                            {
  let bytes            ;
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
    const fileBytes = bytes.slice().buffer               ;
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



window.applyPilotInspect = () => { const d = detectAtsForm(document); return {ats:d.ats, detected:d.isApplicationPage, fields:Object.keys(d.detectedFields).length, hasResume:d.hasResumeUpload}; };

window.applyPilotReviewFill = (profile, bundle) => { const d = detectAtsForm(document); if (!d.isApplicationPage || d.ats === "generic" || !document.querySelector("input[type=email],input[name*=email i],input[type=file]")) return { detected:false }; const r = executeAutofill(profile, bundle, document, {confirmLegalAnswers:false}); return {detected:true, filled:r.filledCount, uncertain:r.uncertainCount, unsupported:r.unsupportedCount}; };
})();
