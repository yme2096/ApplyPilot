export type ProfileStatement = { field: 'fullName' | 'location' | 'graduationYear'; label: string; value: string };

/** Recognize volunteered profile details locally. Saving always requires confirmation. */
export function profileStatement(input: string): ProfileStatement | null {
  const text=input.trim();
  const name=text.match(/^(?:my name(?: is|'s)|i(?:'m| am) called|call me)\s+([\p{L}][\p{L}\p{M} .’'-]{0,158})[.!]?$/iu);
  if(name) {
    const value=name[1].trim().replace(/[.!]+$/,'');
    // Do not turn a sentence with additional instructions into a name.
    if(value && value.split(/\s+/).length<=8 && !/\b(?:and|but|please|update|change|save|my|is|live|from)\b/i.test(value))
      return {field:'fullName',label:'name',value};
  }
  const location=text.match(/^(?:i (?:live|am based) in|i(?:'m| am) from|my (?:current )?location is)\s+([\p{L}][\p{L}\p{M} ,.'’-]{0,158})[.!]?$/iu);
  if(location) {
    const value=location[1].trim().replace(/[.!]+$/,'');
    if(value && !/\b(?:and|but|please|update|change|save|my|is)\b/i.test(value))
      return {field:'location',label:'location',value};
  }
  const year=text.match(/^(?:i (?:graduate|am graduating) in|my graduation year is)\s+(\d{4})[.!]?$/i);
  if(year && Number(year[1])>=1950 && Number(year[1])<=2100)
    return {field:'graduationYear',label:'graduation year',value:year[1]};
  return null;
}
