export type AgentChatAction = 'AGENT_DISCOVER' | 'AGENT_PREPARE_ELIGIBLE' | 'AGENT_STOP' | 'AGENT_RESUME';

/** Match explicit commands only. Questions and quoted text never trigger an action. */
export function agentChatAction(content: string): AgentChatAction | null {
  const command = content.trim();
  if (/^stop autopilot[.!]?$/i.test(command)) return 'AGENT_STOP';
  if (/^resume (?:autopilot|pending applications)[.!]?$/i.test(command)) return 'AGENT_RESUME';
  if (/^prepare (?:resumes|applications|drafts) for (?:all )?eligible (?:jobs|companies|opportunities)[.!]?$/i.test(command)) return 'AGENT_PREPARE_ELIGIBLE';
  if (/^run (?:job )?discovery[.!]?$/i.test(command)) return 'AGENT_DISCOVER';
  return null;
}
