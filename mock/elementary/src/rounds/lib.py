# -*- coding: utf-8 -*-
# 회차 파일 공통 도구: 문항 등록, 초급 어휘 검사, 단어 학습 목록 생성, 사용 지문 기록
import json, re, os, sys
from collections import Counter
W = '/home/user/work/'
V = json.load(open(W + 'vocab_counts.json'))       # 초급 독해 지문의 단어 형태
VOC = json.load(open(W + 'voc.json'))              # 초급 단어장 (뜻)
P = json.load(open(W + 'passages.json'))
GM = {"notice": "알아차리다", "silence": "침묵", "nest": "둥지", "gate": "(학교) 정문, 문", "suffer": "고통받다, 어려움을 겪다", "encourage": "격려하다, 북돋우다", "raise": "기르다; 올리다", "design": "디자인, 설계", "fresh": "신선한, 새로운", "cotton": "목화, 면", "plant": "식물; 심다"}
EN_TYPES = ('글의 주제', '글의 제목', '심경 변화', '빈칸 추론 (낱말)', '빈칸 추론 (구)', '요약문 완성')

def src(sid, n):
    for p in P[sid]:
        if p['n'] == n: return ' '.join(p['s'])
    raise KeyError((sid, n))

def texts(x):
    out = [x.get('passage', ''), x.get('given', ''), x.get('summary', '')]
    if x['type'] in EN_TYPES: out += x['choices']
    for p in x.get('parts', []): out.append(p[1])
    if 'chart' in x:
        c = x['chart']; out += [c['title']] + [r[0] for r in c['rows']] + c['series']
    if 'notice' in x:
        n = x['notice']; out += [n['title'], n['lead']]
        for k, val in n['items']: out += [k] + (val if isinstance(val, list) else [val])
    return re.sub(r'\{\d\||\}|\[\[\d\]\]|<<[^>]*>>', '', ' '.join(out))

def toks(t): return re.findall(r"[A-Za-z]+(?:'[a-z]+)?", t)

class Round:
    def __init__(self, n, allow=()):
        self.n = n; self.Q = []; self.allow = {a.lower() for a in allow}; self.sources = []
    def q(self, **k):
        if 'source' in k: self.sources.append(k['source'])
        self.Q.append(k)
    def check(self):
        bad = {}
        for i, x in enumerate(self.Q, 1):
            for t in toks(texts(x)):
                if t.lower() not in V and t.lower() not in self.allow: bad.setdefault(i, set()).add(t)
        return bad
    def finish(self, words, mean=None):
        mean = mean or {}
        assert len(self.Q) == 17, len(self.Q)
        bad = self.check()
        ans = Counter(x['answer'] for x in self.Q)
        print('answers', sorted(ans.items()))
        if bad: print('NOT IN 초급:', bad); sys.exit(1)
        # 사용 지문 기록 (중복 금지)
        led_p = W + 'used.json'
        led = json.load(open(led_p)) if os.path.exists(led_p) else {}
        mine = [f'{s}#{n}' for s, n in self.sources]
        for r, lst in led.items():
            if int(r) != self.n:
                dup = set(lst) & set(mine)
                assert not dup, f'{r}회와 지문 중복: {dup}'
        assert len(set(mine)) == len(mine), 'same passage twice'
        led[str(self.n)] = mine; json.dump(led, open(led_p, 'w'), indent=0)
        # 단어 학습
        alltext = ' '.join(texts(x) for x in self.Q).lower()
        used_src = set(self.sources)
        sents = [(s, k) for sid, v in P.items() for p in v if (sid, p['n']) not in used_src for s, k in zip(p['s'], p['k'])]
        out = []; miss = []
        for w in words:
            if w.lower()[:4] not in alltext: miss.append('시험에없음:' + w)
            m = mean.get(w) or GM.get(w) or ', '.join(x for x in VOC.get(w, [])[:2])
            if not m: miss.append('뜻없음:' + w); continue
            pat = re.compile(r"\b" + re.escape(w) + (r"(s|es|ed|d|ing)?\b" if ' ' not in w else r"\b"), re.I)
            c = [x for x in sents if pat.search(x[0]) and 5 <= len(x[0].split()) <= 14 and 'passage' not in x[0].lower()]
            c.sort(key=lambda x: len(x[0]))
            e = c[0] if c else ('', '')
            out.append(dict(w=w, m=m, ex=e[0], exk=e[1]))
        if miss: print(miss); sys.exit(1)
        json.dump(self.Q, open(W + f'data/e{self.n}.json', 'w'), ensure_ascii=False, indent=1)
        json.dump(out, open(W + f'data/v{self.n}.json', 'w'), ensure_ascii=False)
        print(f'{self.n}회 OK: 17문항, 단어 {len(out)}개')
