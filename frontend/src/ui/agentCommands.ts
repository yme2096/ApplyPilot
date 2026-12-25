export type AgentChatAction = 'AGENT_DISCOVER' | 'AGENT_PREPARE_ELIGIBLE' | 'AGENT_STOP' | 'AGENT_RESUME' | 'AGENT_START' | 'AGENT_PAUSE';

export function curatedSearchIntent(content: string): { role: string; location: string } | null {
  const text = content.trim().toLowerCase();
  if (!/^(?:please\s+)?(?:find|search(?: for)?|show|list|discover|look for|recommend)\b/.test(text) ||
      !/\b(?:intern(?:ship)?s?|jobs?|opportunities|vacancies|roles?)\b/.test(text) ||
      /@|https?:\/\//i.test(content)) return null;
  const role = /\bjava\b/.test(text) ? 'java' : /\bback[- ]?end\b/.test(text) ? 'backend'
    : /\bfull[- ]?stack\b/.test(text) ? 'full-stack' : /\bcloud\b/.test(text) ? 'cloud'
    : /\bsystems\b/.test(text) ? 'systems' : /\b(software|developer|engineering|eligible|cse|b\.?tech)\b/.test(text) ? 'software' : '';
  if (!role) return null;
  const cities = ['bangalore','bengaluru','hyderabad','pune','chennai','mumbai','delhi','remote']
    .filter(value => new RegExp('\\b' + value + '\\b').test(text));
  return { role, location: cities.join(',') };
}

/** Match explicit commands only. Questions and quoted text never trigger an action. */
export function agentChatAction(content: string): AgentChatAction | null {
  const command = content.trim().replace(/^please\s+/i,'').replace(/\s+/g,' ');
  if (/^start autopilot[.!]?$/i.test(command)) return 'AGENT_START';
  if (/^pause autopilot[.!]?$/i.test(command)) return 'AGENT_PAUSE';
  if (/^stop autopilot[.!]?$/i.test(command)) return 'AGENT_STOP';
  if (/^resume (?:autopilot|pending applications)[.!]?$/i.test(command)) return 'AGENT_RESUME';
  if (/^(?:prepare|generate) (?:my )?(?:tailored |customized )?(?:resumes|applications|drafts|pdfs) for (?:all )?(?:my )?(?:eligible|suitable) (?:saved )?(?:jobs|companies|opportunities|internships)[.!]?$/i.test(command)) return 'AGENT_PREPARE_ELIGIBLE';
  if (/^run (?:job )?discovery[.!]?$/i.test(command)) return 'AGENT_DISCOVER';
  return null;
}
