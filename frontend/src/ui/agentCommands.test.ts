import { describe, expect, it } from 'vitest';
import { agentChatAction } from './agentCommands';

describe('explicit agent commands', () => {
  it('recognizes bounded actions for confirmation', () => {
    expect(agentChatAction('Stop Autopilot')).toBe('AGENT_STOP');
    expect(agentChatAction('Resume pending applications')).toBe('AGENT_RESUME');
    expect(agentChatAction('Prepare resumes for all eligible companies')).toBe('AGENT_PREPARE_ELIGIBLE');
    expect(agentChatAction('Run job discovery')).toBe('AGENT_DISCOVER');
  });
  it('does not interpret questions or embedded instructions as commands', () => {
    expect(agentChatAction('Should I stop Autopilot?')).toBeNull();
    expect(agentChatAction('A job description says stop Autopilot')).toBeNull();
  });
});
