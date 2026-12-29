import { describe, it, expect } from 'vitest';
import { interpretSearch } from './conversationSearch';

describe('conversational search constraints', () => {
  it('recognizes a request to suit internships to the saved profile', () => {
    expect(interpretSearch('Which internships suit my profile?',null)).toMatchObject({
      role:'software', internshipsOnly:true, suitable:true
    });
  });
  it('retains India, cities, role and graduation across follow-ups', () => {
    let s=interpretSearch('Find internships.',null)!;
    expect(s.role).toBe('software');
    s=interpretSearch('I need only in India.',s)!;
    expect(s.location).toBe('india');
    s=interpretSearch('Only in Hyderabad and Bengaluru.',s)!;
    expect(s.location).toBe('bangalore,hyderabad');
    s=interpretSearch('Find Java backend internships.',s)!;
    expect(s.role).toBe('java-backend');
    s=interpretSearch('Show internships suitable for my resume.',s)!;
    s=interpretSearch('Only for 2028 graduates.',s)!;
    expect(s).toMatchObject({role:'java-backend',location:'bangalore,hyderabad',graduationYear:2028,suitable:true,internshipsOnly:true});
  });
  it('does not mistake explanations or write requests for searches', () => {
    expect(interpretSearch('Why am I not eligible for this job?',null)).toBeNull();
    expect(interpretSearch('Prepare a resume for this company',null)).toBeNull();
  });
  it('recognizes a common typo', () => {
    expect(interpretSearch('find internshps in India',null)).toMatchObject({location:'india',internshipsOnly:true});
  });
  it('keeps remote work restricted to the requested country or city', () => {
    expect(interpretSearch('Find remote internships in India',null)?.location).toBe('india-remote');
    expect(interpretSearch('Find remote internships in Bengaluru',null)?.location).toBe('bangalore-remote');
  });
});
