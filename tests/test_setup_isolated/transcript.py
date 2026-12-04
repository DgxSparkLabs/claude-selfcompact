#!/usr/bin/env python3
"""Read a Claude Code transcript (JSONL) and print what the tests check.
Usage: transcript.py FILE [summary|users|wakes|boundaries|results|hints|assistant]
  summary    counts of everything below
  users      plain user messages: time, first 90 characters (the wake message shows up here too)
  wakes      user messages that start with "[selfcompact wake, cycle"
  boundaries compaction boundaries (one per finished compaction)
  results    tool results: time, first 160 characters
  hints      "[selfcompact hint: ..." lines delivered to the agent
  assistant  assistant text: time, first 90 characters"""
import json, re, sys

def rows(p):
    out = []
    for l in open(p, encoding='utf-8'):
        try: out.append(json.loads(l))
        except Exception: pass
    return out

def text_of(c):
    if isinstance(c, list):
        return ' '.join(x.get('text', '') for x in c if isinstance(x, dict) and x.get('type') == 'text')
    return c or ''

def users(rs):
    for d in rs:
        if d.get('type') == 'user' and not d.get('isCompactSummary') and d.get('timestamp'):
            t = text_of(d['message']['content'])
            if t: yield d['timestamp'], t

def results(rs):
    for d in rs:
        c = d.get('message', {}).get('content') if d.get('type') == 'user' else None
        if isinstance(c, list):
            for x in c:
                if isinstance(x, dict) and x.get('type') == 'tool_result':
                    v = x.get('content'); v = ' '.join(y.get('text', '') for y in v) if isinstance(v, list) else str(v)
                    yield d['timestamp'], v

def hints(rs):
    for d in rs:
        if d.get('type') in ('attachment', 'user', 'system'):
            for m in re.findall(r'\[selfcompact hint: ([^\]]+)\]', json.dumps(d.get('attachment', d.get('message', '')))):
                yield d.get('timestamp', '?'), m

def main():
    f = sys.argv[1]
    try: open(f).close()
    except OSError: sys.exit("no transcript yet: " + f)
    cmd = sys.argv[2] if len(sys.argv) > 2 else 'summary'
    rs = rows(f)
    wakes = [(t, x) for t, x in users(rs) if '[selfcompact wake, cycle' in x]
    bounds = [d['timestamp'] for d in rs if d.get('subtype') == 'compact_boundary']
    if cmd == 'summary':
        print(f'rows={len(rs)} compactions={len(bounds)} wakes={len(wakes)} hints={[m for _, m in hints(rs)]}')
        print('refused tool results:', sum('Refused' in v for _, v in results(rs)))
    elif cmd == 'users': [print(t, x[:90].replace('\n', ' ')) for t, x in users(rs)]
    elif cmd == 'wakes': [print(t, x[:200].replace('\n', ' ')) for t, x in wakes]
    elif cmd == 'boundaries': [print(t) for t in bounds]
    elif cmd == 'results': [print(t, v[:160].replace('\n', ' ')) for t, v in results(rs)]
    elif cmd == 'hints': [print(t, m) for t, m in hints(rs)]
    elif cmd == 'assistant':
        for d in rs:
            if d.get('type') == 'assistant':
                for x in d['message']['content']:
                    if x.get('type') == 'text': print(d['timestamp'], x['text'][:90].replace('\n', ' '))
    else: print(__doc__); sys.exit(2)

main()
