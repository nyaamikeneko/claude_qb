"""問題PDFと data/explanations.txt から data/questions.json と data/img/ を作る。

使い方: pip install pymupdf pillow && python3 tools/build_data.py <問題PDF>
data/ は公開リポジトリに入れない（.gitignore 済み）。
"""
import io, json, re, sys
from pathlib import Path
import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
Q_PAGES = 138  # これ以降は巻末解答

CATEGORY = {
    '大動脈疾患': '大動脈・血管', '大動脈・末梢動脈疾患': '大動脈・血管', '静脈疾患': '大動脈・血管',
    '心筋症・心筋炎': '心筋・心膜疾患', '心膜疾患': '心筋・心膜疾患',
    '弁膜症': '弁膜症・心内膜炎・腫瘍', '感染性心内膜炎': '弁膜症・心内膜炎・腫瘍', '心臓腫瘍': '弁膜症・心内膜炎・腫瘍',
    '医療安全・手技': '救急・その他', '呼吸器・その他': '救急・その他', '救急・ショック': '救急・その他',
}
# estimated: 資料に解答がない問題の推定解答 / caution: 解答や問題文に疑問がある問題の注記
_over = json.loads((DATA / 'overrides.json').read_text())
ESTIMATED, CAUTION = _over['estimated'], _over['caution']
ROTATE = {'2022C63': 90, '2025C32': -90}          # 横倒しの図
CROP_TOP = {'2024B64': 0.125}                      # 画面に写り込んだ氏名・施設名を除く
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


def parse_answers(doc):
    answers, cur = {}, None
    for i in range(Q_PAGES, doc.page_count):
        for line in doc[i].get_text().split('\n'):
            m = re.fullmatch(r'(20\d\d)([A-C])(\d+)', squash(line))
            if m:
                cur = answers.setdefault(squash(line), [])
            elif cur is not None and line.strip():
                cur.append(line.strip())
    return {k: v[0] for k, v in answers.items()}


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
    answers = parse_answers(doc)
    expl = {}
    for line in (DATA / 'explanations.txt').read_text().splitlines():
        p = line.split('|')
        expl[int(p[0])] = p[1:]
    (DATA / 'img').mkdir(parents=True, exist_ok=True)
    for f in (DATA / 'img').glob('*.jpg'):
        f.unlink()
    qs = []
    for i in range(Q_PAGES):
        text = doc[i].get_text()
        m = re.search(r'([\d ]{4,})年度　(\w) 問 ([\d ]+)', text)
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
            raw = answers[qid]
            e = expl[n]
            q = dict(id=qid, n=n, year=int(year), sec=sec, num=int(num), cat=CATEGORY.get(e[0], e[0]), dx=e[1],
                     stem=stem, opts=opts, ans=re.findall(r'[a-e]', raw), point=e[2], ex=e[3:8], img=[])
            q['src'] = '仮解答' if int(year) <= 2023 else '解答'
            if qid in ESTIMATED:
                q['ans'], q['src'] = [ESTIMATED[qid]], '推定'
            if qid in CAUTION:
                q['note'] = CAUTION[qid]
            assert len(opts) == 5 and q['ans'] and len(q['ex']) == 5, qid
            qs.append(q)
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


main(sys.argv[1])
