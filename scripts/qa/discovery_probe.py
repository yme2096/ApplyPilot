"""Bounded public-board sample probe. No account data or application submissions."""
import concurrent.futures
import json
import re
import urllib.error
import urllib.request
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
import sys


def endpoint(board):
    slug = board.rstrip('/').split('/')[-1]
    if 'greenhouse.io' in board:
        return f'https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true', 'jobs'
    if 'lever.co' in board:
        return f'https://api.lever.co/v0/postings/{slug}?mode=json', None
    if 'ashbyhq.com' in board:
        return f'https://api.ashbyhq.com/posting-api/job-board/{slug}', 'jobs'
    if 'smartrecruiters.com' in board:
        return f'https://api.smartrecruiters.com/v1/companies/{slug}/postings?destination=PUBLIC&limit=100', 'content'
    return 'https://www.arbeitnow.com/api/job-board-api', 'data'


def probe(board):
    url, field = endpoint(board)
    try:
        request = urllib.request.Request(url, headers={'Accept': 'application/json', 'User-Agent': 'ApplyPilot-public-feed-check/1.0'})
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read(12_000_001)
            if len(raw) > 12_000_000:
                return {'board': board, 'status': 'SIZE_LIMIT'}
            payload = json.loads(raw)
        rows = payload.get(field, []) if field else payload
        if not isinstance(rows, list):
            return {'board': board, 'status': 'INVALID_RESPONSE'}
        rows = [r for r in rows if isinstance(r, dict) and r.get('isListed', True) and r.get('visibility', 'PUBLIC') == 'PUBLIC']
        india = re.compile(r'\b(india|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|gurugram|gurgaon|noida|delhi)\b', re.I)
        def location(row):
            loc = row.get('location', '')
            if isinstance(loc, dict):
                loc = loc.get('name', '') or loc.get('fullLocation', '')
            return str(loc) + ' ' + str((row.get('categories') or {}).get('location', ''))
        titles = lambda r: str(r.get('title', '') or r.get('text', '') or r.get('name', ''))
        software = re.compile(r'\b(software|developer|backend|frontend|full.stack|sde|swe)\b', re.I)
        urls = {}
        for row in rows:
            url = row.get('absolute_url') or row.get('hostedUrl') or row.get('jobUrl') or row.get('url') or row.get('postingUrl')
            if not url and 'smartrecruiters.com' in board and row.get('id'):
                url = f'https://jobs.smartrecruiters.com/{board.split("/")[-1]}/{row["id"]}'
            if not url:
                continue
            parsed = urllib.parse.urlsplit(url)
            if parsed.scheme != 'https' or not parsed.hostname or parsed.username:
                continue
            deadline = row.get('validThrough') or row.get('expiresAt')
            if isinstance(deadline, str):
                try:
                    dt = datetime.fromisoformat(deadline.replace('Z', '+00:00'))
                    if dt.tzinfo and dt < datetime.now(timezone.utc):
                        continue
                except ValueError:
                    pass
            canonical = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc.lower(), parsed.path.rstrip('/'), '', ''))
            urls[canonical] = bool(india.search(location(row)))
        return {'board': board, 'status': 'OK', 'sample': len(rows), '_urls': urls,
                'india': sum(bool(india.search(location(r))) for r in rows),
                'indiaSoftware': sum(bool(india.search(location(r)) and software.search(titles(r))) for r in rows)}
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        return {'board': board, 'status': f'HTTP_{exc.code}' if isinstance(exc, urllib.error.HTTPError) else type(exc).__name__}


def check_link(url):
    allowed = ('greenhouse.io', 'lever.co', 'ashbyhq.com', 'smartrecruiters.com')
    def permitted(target):
        parsed = urllib.parse.urlsplit(target)
        return parsed.scheme == 'https' and not parsed.username and any(
            (parsed.hostname or '') == suffix or (parsed.hostname or '').endswith('.' + suffix) for suffix in allowed)
    class RestrictedRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            if not permitted(newurl):
                raise urllib.error.HTTPError(newurl, code, 'Redirect outside approved ATS hosts', headers, fp)
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    host = urllib.parse.urlsplit(url).hostname or ''
    if not any(host == suffix or host.endswith('.' + suffix) for suffix in allowed):
        return {'host': host, 'status': 'NOT_CHECKED'}
    try:
        with urllib.request.build_opener(RestrictedRedirect).open(urllib.request.Request(url, method='HEAD'), timeout=10) as response:
            return {'host': host, 'status': response.status, 'finalHost': urllib.parse.urlsplit(response.url).hostname}
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return {'host': host, 'status': f'HTTP_{exc.code}' if isinstance(exc, urllib.error.HTTPError) else type(exc).__name__}


if __name__ == '__main__':
    config = Path('backend/src/main/resources/application-realcloud.yml').read_text(encoding='utf-8')
    value = re.search(r'^    boards: (.+)$', config, re.M).group(1).strip()
    if value.startswith('${'):
        value = value.split(':', 1)[1].removesuffix('}')
    configured = value.split(',')
    candidates = [
        'https://jobs.ashbyhq.com/postman', 'https://jobs.ashbyhq.com/browserstack',
        'https://jobs.ashbyhq.com/linear', 'https://jobs.ashbyhq.com/ramp',
        'https://boards.greenhouse.io/razorpay', 'https://boards.greenhouse.io/meesho',
        'https://boards.greenhouse.io/freshworks', 'https://boards.greenhouse.io/phonepe',
        'https://careers.smartrecruiters.com/Siemens', 'https://careers.smartrecruiters.com/WalmartGlobalTech',
    ]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(probe, configured if '--configured-only' in sys.argv else configured + candidates))
        unique = {}
        samples = {}
        for result in results:
            urls = result.pop('_urls', {})
            unique.update(urls)
            if urls:
                provider = urllib.parse.urlsplit(result['board']).hostname
                samples.setdefault(provider, next(iter(urls)))
            print(json.dumps(result), flush=True)
        print(json.dumps({'summary': {'boards': len(results), 'successful': sum(r['status'] == 'OK' for r in results),
            'uniqueListedHttpsUrlsWithoutKnownExpiredDeadline': len(unique), 'indiaListedUrls': sum(unique.values()),
            'note': 'Bounded first-page samples; no individual application URL reachability guarantee.'}}))
        if '--check-links' in sys.argv:
            for result in pool.map(check_link, list(samples.values())[:6]):
                print(json.dumps({'linkCheck': result}))
