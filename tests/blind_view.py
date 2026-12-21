#!/usr/bin/env python3
"""The blind view of the blind solve (skill/noema-pack-builder/scripts/blind_view.py): nothing of the key reaches the view —
no reason, reasons-index, best, why, fb, ok, to, scores, explanations — every type gets an answer shape, the key written into
those shapes grades right, and a wrong answer is a mismatch. Run: python3 tests/blind_view.py"""
import json, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, 'skill', 'noema-pack-builder', 'scripts', 'blind_view.py')
sys.path.insert(0, os.path.dirname(SCRIPT))
import blind_view as B   # noqa: E402

SECRET = 'SECRET-KEY-TEXT'   # in every key field: it must never be in a view
X = lambda i, t, **k: {'id': f'ch01-e{i:03d}', 'type': t, 'section': 'ch01-s01', 'q': f'question {i}', 'explain': SECRET, **k}
EX = [
    X(1, 'mcq', options=['a', 'b', 'c'], answer=1, why=[SECRET] * 3),
    X(2, 'odd', options=['a', 'b', 'c', 'd'], answer=3),
    X(3, 'tf', answer=False),
    X(4, 'order', items=['first', 'second', 'third', 'fourth']),
    X(5, 'match', pairs=[['L1', 'R1'], ['L2', 'R2'], ['L3', 'R3']]),
    X(6, 'bucket', buckets=['B0', 'B1'], items=[{'text': 'i0', 'bucket': 1}, {'text': 'i1', 'bucket': 0}, {'text': 'i2', 'bucket': 1}]),
    {'id': 'ch01-e007', 'type': 'cloze', 'section': 'ch01-s01', 'text': 'A [[x|ex]] and [[y]] or [[p]] [[q]].', 'bank': ['z'], 'anyOrder': [[2, 3]], 'explain': SECRET},
    X(8, 'spotbug', lines=['l0', 'l1', 'l2'], bugs=[2], fix=SECRET),
    X(9, 'calc', answer=42.5, tolerance=0.5, unit='ms'),
    X(10, 'write', solution=SECRET, keywords=['merge into', 'when matched'], lang='sql'),
    X(11, 'free', model=SECRET, rubric=[SECRET]),
    X(12, 'flaw', lines=['s0', 's1', 's2'], flaws=[1], reasons=['r0', 'r1', 'r2'], reason=2, fix=SECRET),
    X(13, 'case', parts=[{'q': 'p1', 'type': 'mcq', 'options': ['a', 'b'], 'answer': 0, 'explain': SECRET}, {'q': 'p2', 'type': 'calc', 'answer': 3, 'tolerance': 0}]),
    X(14, 'predict', options=['up', 'down', 'flat'], answer=2, outcome=SECRET, why=[SECRET] * 3),
    X(15, 'tree', start='a', nodes={'a': {'q': 'qa', 'options': [{'text': 'go b', 'ok': True, 'fb': SECRET, 'to': 'b'}, {'text': 'stop', 'ok': False, 'fb': SECRET}]},
                                   'b': {'q': 'qb', 'options': [{'text': 'x', 'ok': False, 'fb': SECRET}, {'text': 'y', 'ok': True, 'fb': SECRET}]}}),
    X(16, 'inquiry', options=['o0', 'o1', 'o2'], scores=[1, 3, 0], why=[SECRET] * 3),
    X(17, 'debate', sides=[{'position': 'pro', 'counters': ['c0', 'c1'], 'best': 1, 'why': [SECRET, SECRET]},
                          {'position': 'con', 'counters': ['d0', 'd1', 'd2'], 'best': 0, 'why': [SECRET] * 3}]),
    X(18, 'scenario', steps=[{'prompt': 'next?', 'options': [{'text': 'a', 'ok': False, 'fb': SECRET}, {'text': 'b', 'ok': True, 'fb': SECRET}]}]),
    X(19, 'img_drag', media='aa-grid', targets=['arom', 'sulf'], distractors=['decoy']),
    X(20, 'img_select', media='aa-grid', targets=['arom', 'sulf']),
    X(21, 'img_hotspot', media='aa-grid', answer=['arom']),
    {'id': 'ch01-e022', 'type': 'cloze', 'section': 'ch01-s01', 'text': '[[y|x]] and [[x]]', 'anyOrder': [[0, 1]]},
    X(23, 'img_label', media='aa-grid', regions=[{'id': 'lv', 'shape': 'rect', 'x': 0, 'y': 0, 'w': 10, 'h': 10, 'label': 'left ventricle', 'accept': ['LV']}]),
]
PATCHED = X(24, 'tf', answer=True)   # patches/*.json: appended exercises are solved blind too (as make_pack.py packs them)
FB = {'ok': False, 'to': None, 'fb': None, 'best': None, 'reason': None, 'scores': None, 'why': None, 'explain': None, 'bugs': None,
      'flaws': None, 'solution': None, 'keywords': None, 'model': None, 'rubric': None, 'fix': None, 'outcome': None}


def keys_of(o):
    if isinstance(o, dict):
        for k, v in o.items(): yield k; yield from keys_of(v)
    elif isinstance(o, list):
        for v in o: yield from keys_of(v)


def fill(t, k):
    """the key, written as an answer of the view"""
    if t == 'case': return {'parts': [fill(p['type'], pk) for p, pk in zip(EX[12]['parts'], k['parts'])]}
    if t == 'cloze': return {'blanks': [alts[0] for alts in k['blanks']]}
    if t == 'write': return {'text': 'MERGE INTO t USING s ON … WHEN MATCHED THEN UPDATE'}
    return {f: v for f, v in k.items() if f not in ('tolerance', 'anyOrder', 'judge')} or {'text': 'something'}


d = tempfile.mkdtemp()
try:
    os.makedirs(os.path.join(d, 'chapters'))
    shutil.copytree(os.path.join(ROOT, 'tests', 'fixtures', 'visual_q5d', 'media'), os.path.join(d, 'media'))
    json.dump({'id': 'ch01', 'sections': [], 'exercises': EX, 'flashcards': [], 'pitfalls': [], 'debug': []}, open(os.path.join(d, 'chapters', 'ch01.json'), 'w', encoding='utf-8'))
    json.dump({'id': 'bv', 'title': 'blind view'}, open(os.path.join(d, 'subject.json'), 'w', encoding='utf-8'))
    os.makedirs(os.path.join(d, 'patches'))
    json.dump({'patches': [{'chapter': 'ch01', 'appendExercises': [PATCHED]}]}, open(os.path.join(d, 'patches', 'p1.json'), 'w', encoding='utf-8'))
    subprocess.run([sys.executable, SCRIPT, d], check=True)
    V = json.load(open(os.path.join(d, 'build', 'blind', 'ch01.json'), encoding='utf-8'))
    raw = json.dumps(V)
    assert SECRET not in raw, 'a key text reached the blind view'
    leaked = set(keys_of(V['exercises'])) & set(FB)
    assert not leaked, f'key fields in the view: {leaked}'
    assert 'reasons' not in set(keys_of(V['exercises'])), 'the flaw reasons travel as "choices", never "reasons"'
    by = {x['id']: x for x in V['exercises']}
    assert len(by) == len(EX) + 1 and 'ch01-e024' in by and all('answer' in x for x in by.values()), 'every exercise, patched ones too, has an answer shape'
    assert by['ch01-e017']['answer'] == {'strongest': [None, None]} and by['ch01-e017']['sides'][0] == {'position': 'pro', 'counters': ['c0', 'c1']}
    assert by['ch01-e015']['answer'] == {'picks': {'a': None, 'b': None}} and by['ch01-e015']['nodes']['a'] == {'q': 'qa', 'options': ['go b', 'stop']}
    assert by['ch01-e019']['answer'] == {'slots': {'1': None, '2': None}} and 'decoy' in by['ch01-e019']['chips'] and by['ch01-e019']['picture'].endswith('ch01-e019.png')
    assert by['ch01-e020']['answer'] == {'slots': {'1': None, '2': None}} and set(by['ch01-e020']['options']) == {'1', '2'}
    assert by['ch01-e012']['choices'] == ['r0', 'r1', 'r2'] and by['ch01-e012']['answer'] == {'lines': [], 'choice': None}
    assert by['ch01-e004']['items'] != ['first', 'second', 'third', 'fourth'], 'an order exercise is shuffled'
    assert '[[1]]' in by['ch01-e007']['text'] and 'ex' not in by['ch01-e007']['text']
    # nothing answered → every exercise "not answered", exit 1
    assert subprocess.run([sys.executable, SCRIPT, 'check', d], capture_output=True, text=True, encoding='utf-8').returncode == 1
    # the key as the answers → all right (the judged ones listed), exit 0
    for e in EX + [PATCHED]:
        _, k = B.view(e, B.media_of(d)); by[e['id']]['answer'] = fill(e['type'], k)
    by['ch01-e022']['answer'] = {'blanks': ['x', 'y']}   # the overlapping alternatives, matched one to one
    by['ch01-e023']['answer'] = {'slots': {'1': 'LV'}}   # an accepted name
    json.dump(V, open(os.path.join(d, 'build', 'blind', 'ch01.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    r = subprocess.run([sys.executable, SCRIPT, 'check', d], capture_output=True, text=True, encoding='utf-8')
    assert r.returncode == 0 and '0 mismatch(es)' in r.stdout and '2 to judge' in r.stdout, r.stdout
    # wrong answers → mismatches named
    by['ch01-e017']['answer'] = {'strongest': [0, 0]}; by['ch01-e015']['answer'] = {'picks': {'a': 1, 'b': 1}}
    by['ch01-e019']['answer'] = {'slots': {'1': 'decoy', '2': by['ch01-e019']['answer']['slots']['2']}}
    by['ch01-e012']['answer'] = {'lines': [1], 'choice': 0}
    json.dump(V, open(os.path.join(d, 'build', 'blind', 'ch01.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    r = subprocess.run([sys.executable, SCRIPT, 'check', d], capture_output=True, text=True, encoding='utf-8')
    assert r.returncode == 1 and '4 mismatch(es)' in r.stdout, r.stdout
    for i in ('ch01-e017', 'ch01-e015', 'ch01-e019', 'ch01-e012'): assert f'✗ {i}' in r.stdout, i
    assert '"mismatches": [{"id": "ch01-e012"' in r.stdout
    # the app's own grading rules: a repeated answer counts once, a small typo in a typed label passes, every part of a case
    by['ch01-e022']['answer'] = {'blanks': ['x', 'x']}
    by['ch01-e023']['answer'] = {'slots': {'1': 'left ventrcle'}}
    by['ch01-e013']['answer'] = {'parts': [by['ch01-e013']['answer']['parts'][0]]}
    json.dump(V, open(os.path.join(d, 'build', 'blind', 'ch01.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    r = subprocess.run([sys.executable, SCRIPT, 'check', d], capture_output=True, text=True, encoding='utf-8')
    assert r.returncode == 1 and '6 mismatch(es)' in r.stdout, r.stdout
    for i in ('ch01-e013', 'ch01-e022'): assert f'✗ {i}' in r.stdout, i
    assert '✗ ch01-e023' not in r.stdout, 'a small typo in a typed label passes, as in the app'
    print('blind view OK')
finally:
    shutil.rmtree(d, ignore_errors=True)
