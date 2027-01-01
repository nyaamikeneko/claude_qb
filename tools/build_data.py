"""大学の過去問PDFから data/<科目>/questions.json と img/ を作る。

使い方: pip install pymupdf pillow && python3 tools/build_data.py <科目id> <問題PDF>
対応するPDF: 1問ごとに「20XX年度　A 問 12」の見出しと「□ 完了」があり、巻末に解答一覧があるもの。
読む設定（どちらも任意。形式は AGENTS.md）: data/<科目>/explanations.txt, overrides.json
data/ は公開リポジトリに入れない（.gitignore 済み）。
"""
import io, json, re, sys
from pathlib import Path
import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
if len(sys.argv) != 3 or not re.fullmatch(r'[a-z0-9-]+', sys.argv[1]):
    sys.exit(__doc__)
DATA = ROOT / 'data' / sys.argv[1]
DATA.mkdir(parents=True, exist_ok=True)
_f = DATA / 'overrides.json'
CONF = json.loads(_f.read_text()) if _f.exists() else {}
CATEGORY = CONF.get('category', {})      # 分野名の置き換え {元: 新}
ESTIMATED = CONF.get('estimated', {})    # 資料に解答がない問題の推定解答 {id: 'a'}
CAUTION = CONF.get('caution', {})        # 解答や問題文に疑問がある問題の注記 {id: 文}
ROTATE = CONF.get('rotate', {})          # 横倒しの図 {id: 角度}
CROP_TOP = CONF.get('crop_top', {})      # 図の上端を切る割合 {id: 0.125}（氏名などの写り込み）
PROVISIONAL = CONF.get('provisional_until', 0)  # この年度までは「仮解答」と表示する
HEAD = r'([\d ]{4,})年度　(\w) 問 ([\d ]+)'
ANS = r'(20\d\d)([A-Z])(\d+)'
CJK = r'[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]'


def squash(s):
    return s.replace(' ', '').strip()


def tidy(s):
    s = re.sub(rf'(?<=[\x21-\x7e]) +(?={CJK})|(?<={CJK}) +(?=[\x21-\x7e])', '', s)
    return s.strip()


def join_lines(text):
    out = ''
    for line in text.split('\n'):
        line = line.strip()
        if not line:
            continue
        width = sum(1 if ord(c) < 0x2000 else 2 for c in line)
        if out and not out.endswith('\n') and re.search(r'[0-9A-Za-z,:]$', out) and re.match(r'[A-Za-z]', line):
            out += ' '
        out += line
        if line.endswith('。') and width < 68 or line.endswith('か。'):
            out += '\n'
    return '\n'.join(tidy(l) for l in out.strip().split('\n'))


def answer_start(doc):
    """巻末解答の最初のページ（なければ総ページ数）"""
    for i in range(doc.page_count):
        t = doc[i].get_text()
        if not re.search(HEAD, t) and sum(bool(re.fullmatch(ANS, squash(l))) for l in t.split('\n')) >= 3:
            return i
    return doc.page_count


def parse_answers(doc, first):
    answers, cur = {}, None
    for i in range(first, doc.page_count):
        for line in doc[i].get_text().split('\n'):
            m = re.fullmatch(ANS, squash(line))
            if m:
                cur = answers.setdefault(squash(line), [])
            elif cur is not None and line.strip():
                cur.append(line.strip())
    return {k: v[0] for k, v in answers.items() if v}


def figures(page):
    """実際に見えている図だけを返す（切り抜きで隠れた別問題の図を除く）。"""
    words = [(pymupdf.Rect(w[:4]), w[4]) for w in page.get_text('words')]
    for info in page.get_image_info():
        r = pymupdf.Rect(info['bbox'])
        if r.y1 > 776:
            continue
        if any(r.contains(w) for w, _ in words):
            continue
        im = Image.open(io.BytesIO(page.get_pixmap(clip=r, dpi=60).tobytes('png'))).convert('L')
        if im.getextrema()[0] > 235:
            continue
        yield r, info


def main(pdf):
    doc = pymupdf.open(pdf)
    first = answer_start(doc)
    answers = parse_answers(doc, first)
    expl, f = {}, DATA / 'explanations.txt'
    for line in f.read_text().splitlines() if f.exists() else []:
        p = line.split('|')
        if len(p) != 9:
            sys.exit(f'explanations.txt の列数が9でない行: {line[:40]}')
        expl[int(p[0])] = p[1:]
    (DATA / 'img').mkdir(parents=True, exist_ok=True)
    for f in (DATA / 'img').glob('*.jpg'):
        f.unlink()
    qs = []
    for i in range(first):
        text = doc[i].get_text()
        m = re.search(HEAD, text)
        if m:
            year, sec, num = squash(m[1]), m[2], squash(m[3])
            body = text.split('□ 完了', 1)[1].strip()
            parts = re.split(r'\n\s*([a-e])[.．]?[ \u3000]+(?=\S)', body)
            stem = join_lines(re.sub(r'^問\s*\d+\s*', '', parts[0]))
            opts = []
            for o in parts[2::2]:
                o = re.split(r'\n\s*(?:別\s*冊|N[oO]\.|№)', o)[0]
                opts.append(tidy(''.join(x.strip() for x in o.split('\n'))))
            qid, n = f'{year}{sec}{num}', len(qs) + 1
            raw = answers.get(qid, '')
            e = expl.get(n, ['未分類'] + [''] * 7)
            q = dict(id=qid, n=n, year=int(year), sec=sec, num=int(num), cat=CATEGORY.get(e[0], e[0]), dx=e[1],
                     stem=stem, opts=opts, ans=re.findall(r'[a-e]', raw), point=e[2], ex=e[3:8], img=[])
            q['src'] = '仮解答' if int(year) <= PROVISIONAL else '解答'
            if qid in ESTIMATED:
                q['ans'], q['src'] = [ESTIMATED[qid]], '推定'
            if qid in CAUTION:
                q['note'] = CAUTION[qid]
            qs.append(q)
        if not qs:
            continue  # 表紙など
        q = qs[-1]
        for r, info in figures(doc[i]):
            dpi = min(220, max(110, 72 * info['width'] / r.width))
            im = Image.open(io.BytesIO(doc[i].get_pixmap(clip=r, dpi=int(dpi)).tobytes('png'))).convert('RGB')
            if q['id'] in ROTATE:
                im = im.rotate(ROTATE[q['id']], expand=True)
            if q['id'] in CROP_TOP:
                im = im.crop((0, int(im.height * CROP_TOP[q['id']]), im.width, im.height))
            name = f"{q['id']}-{len(q['img']) + 1}.jpg"
            im.save(DATA / 'img' / name, quality=82)
            q['img'].append([name, im.width, im.height])
    (DATA / 'questions.json').write_text('[\n' + ',\n'.join(json.dumps(q, ensure_ascii=False) for q in qs) + '\n]\n')
    need = [q['id'] for q in qs if '別冊' in q['stem'] and not q['img']]
    print(len(qs), '問 / 図', sum(len(q['img']) for q in qs), '/ 図が必要なのにない問題:', need,
          '/ 図の記載がないのに図がある問題:', [q['id'] for q in qs if q['img'] and '別冊' not in q['stem']])

    for name, ids in {
        '選択肢が5個でない': [q['id'] for q in qs if len(q['opts']) != 5],
        '解答を読み取れない': [q['id'] for q in qs if not q['ans']],
        '解説がない': [f"{q['n']}:{q['id']}" for q in qs if not q['point']],
    }.items():
        if ids:
            print(f'要対応 {name}（{len(ids)}問）:', ' '.join(ids))


main(sys.argv[2])
