export type SearchContext = { role: string; location: string; internshipsOnly: boolean; graduationYear?: number; suitable?: boolean };
const places: [string, string[]][] = [
  ['india',['india','indian']], ['bangalore',['bangalore','bengaluru']], ['hyderabad',['hyderabad']],
  ['chennai',['chennai','madras']], ['pune',['pune']], ['mumbai',['mumbai','bombay']],
  ['delhi',['new delhi','delhi']], ['noida',['noida']], ['gurugram',['gurugram','gurgaon']],
  ['kolkata',['kolkata','calcutta']], ['ahmedabad',['ahmedabad']], ['kochi',['kochi','cochin']],
  ['chandigarh',['chandigarh']], ['remote',['remote']]
];
const escape = (s:string) => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function near(a:string,b:string) {
  if (Math.abs(a.length-b.length)>1 || a.length<5) return false;
  const row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}
  return row[b.length]<=1;
}
export function interpretSearch(content:string, previous:SearchContext|null):SearchContext|null {
  const text=content.toLowerCase().trim();
  if (/https?:\/\/|@/.test(text)) return null;
  if (/^(?:please\s+)?(?:prepare|tailor|customize|create|download|apply|track|start|pause|resume|stop)\b/.test(text)) return null;
  const words=text.match(/[a-z]+/g)??[];
  const has=(term:string)=>new RegExp('\\b'+escape(term)+'\\b').test(text) || words.some(w=>near(w,term));
  const internship=words.some(w=>['intern','interns','internship','internships'].some(t=>w===t||near(w,t)));
  const searchVerb=/\b(find|search|show|list|discover|recommend|need|looking|want|only|for|in|from|just)\b/.test(text);
  const found=places.filter(([,aliases])=>aliases.some(has)).map(([p])=>p);
  const year=Number(text.match(/\b(20\d{2})\b/)?.[1])||undefined;
  const role=has('java') && /\b(?:backend|back.end)\b/.test(text)?'java-backend':has('java')?'java':
    /\b(?:backend|back.end)\b/.test(text)?'backend': /\bfull[- ]?stack\b/.test(text)?'full-stack':
    /\b(?:software|swe|sde|developer|engineering)\b/.test(text)?'software':has('cloud')?'cloud':has('systems')?'systems':'';
  const jobWords=/\b(?:jobs?|roles?|opportunities|vacancies)\b/.test(text);
  const follow=previous && (found.length>0 || year || role) && (searchVerb || /^(?:i (?:need|want)|only|just|in|for)\b/.test(text)) &&
    !/\b(?:resume|application|profile|autopilot|company|why|explain|download|prepare|tailor)\b/.test(text);
  if ((!internship && !jobWords && !follow) || (!searchVerb && !internship && !jobWords)) return null;
  if (/\b(?:why|explain|how)\b/.test(text)) return null;
  const base:SearchContext=previous ? {...previous} : {role:'software',location:'',internshipsOnly:true};
  if(role) base.role=role;
  if(found.length) {
    const cities=found.filter(p=>p!=='india' && p!=='remote');
    if(found.includes('remote') && (found.includes('india') || cities.length))
      base.location=(cities.length ? cities : ['india']).map(p=>p+'-remote').join(',');
    else base.location=cities.length ? cities.join(',') : found.join(',');
  }
  if(year && year>=1950 && year<=2100) base.graduationYear=year;
  if(internship) base.internshipsOnly=true; else if(jobWords && !follow) base.internshipsOnly=false;
  if(/\b(?:suit|suitable|match|eligible|resume|profile)\b/.test(text)) base.suitable=true;
  return base;
}
