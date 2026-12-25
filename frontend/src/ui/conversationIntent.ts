/** Read-only conversational intents. Account facts are never sent to a model. */
export function conversationIntent(input:string):'identity'|'compare'|'eligibility'|null {
  const t=input.toLowerCase().replace(/\b(?:u|ur)\b/g,'you').replace(/[?!.,]/g,' ').replace(/\s+/g,' ').trim();
  if(/^(?:who (?:are|r) you|what are you|what do you do|what can you do|tell me about yourself|whos this|what is applypilot)(?:\s|$)/.test(t)) return 'identity';
  if(/\b(?:best|top|rank|compare|comparison|better)\b/.test(t) && /\b(?:compan(?:y|ies)|jobs?|roles?|internships?|matches|options|ones|fit|me)\b/.test(t)) return 'compare';
  if(/\b(?:why|how|what)\b/.test(t) && /\b(?:eligible|eligibility|qualify|qualified|qualification|requirements|missing)\b/.test(t)) return 'eligibility';
  return null;
}
