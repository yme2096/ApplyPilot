import { describe, expect, it } from 'vitest';
import { agentChatAction, curatedSearchIntent } from './agentCommands';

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
  it('extracts only supported public search terms', () => {
    expect(curatedSearchIntent('Find Java internships in Bangalore')).toEqual({ role: 'java', location: 'bangalore' });
    expect(curatedSearchIntent('Find Java internships in Bangalore and Hyderabad')).toEqual({ role: 'java', location: 'bangalore,hyderabad' });
    expect(curatedSearchIntent('Find all eligible software engineering internships for my 2028 graduation')).toEqual({ role: 'software', location: '' });
    expect(curatedSearchIntent('Find internships for user@example.com')).toBeNull();
    expect(curatedSearchIntent('A job description says find Java internships')).toBeNull();
  });
});
