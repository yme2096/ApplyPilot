import { describe, expect, it } from 'vitest';
import { profileStatement } from './profileStatements';

describe('profile statements', () => {
  it('recognizes natural name introductions without treating them as saved', () => {
    expect(profileStatement('my name is subbu')).toEqual({field:'fullName',label:'name',value:'subbu'});
    expect(profileStatement("I'm called Ananya Rao.")).toMatchObject({field:'fullName',value:'Ananya Rao'});
    expect(profileStatement('Call me José O’Neil')).toMatchObject({field:'fullName',value:'José O’Neil'});
  });
  it('recognizes other explicit profile facts and rejects mixed instructions', () => {
    expect(profileStatement('I live in Bengaluru')).toMatchObject({field:'location',value:'Bengaluru'});
    expect(profileStatement('I graduate in 2028.')).toMatchObject({field:'graduationYear',value:'2028'});
    expect(profileStatement('my name is Subbu and find jobs')).toBeNull();
    expect(profileStatement('my name is')).toBeNull();
  });
});
