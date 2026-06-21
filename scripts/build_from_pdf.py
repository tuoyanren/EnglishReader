# -*- coding: utf-8 -*-
"""
PDF 预处理脚本 — 基于 PyMuPDF 左栏提取 + RapidOCR
用法: python scripts/build_from_pdf.py --pdf "文件.pdf" --out data/文件.json
"""

import os, re, json, sys, argparse
import fitz
import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

ARTICLE_X1_MAX = 340

NOISE_RE = re.compile(
    r'(名词[：:]|动词[：:]|形容词[：:]|副词[：:]|同义词[：:]|常用搭配[：:]|'
    r'^第\d+段\s*$|^\d+/\d+\s*$|^[·•]|长难句精讲|重点短语|写作技巧|背景知识|'
    r'段落大意|本课程来自|^\d+\.\s+"[a-z]|词：|^\d+\.\s*$)'
)

CUT_PATTERNS = [
    r'1\.\s+"[a-z]',
    r'长难句精讲',
    r'重点短语',
    r'写作技巧',
    r'段落大意',
    r'\d+\.\s+[A-Za-z\s]+',
    r'用\u2018But\u2019转折',
]
CUT_RE = re.compile('|'.join(CUT_PATTERNS))


def is_noise(line):
    s = line.strip()
    return bool(s and NOISE_RE.search(s))


def cn_ratio(s):
    cn = len(re.findall(r'[\u4e00-\u9fff]', s))
    return cn / max(len(s), 1)


def truncate_chinese(cn):
    m = CUT_RE.search(cn)
    if m:
        cn = cn[:m.start()].strip()
    return cn


def ocr_page1(page, dpi=300):
    mat = fitz.Matrix(dpi / 72, dpi / 72)
    pix = page.get_pixmap(matrix=mat, colorspace=fitz.csRGB)
    img_w, img_h = pix.width, pix.height
    pdf_w = page.rect.width

    engine = RapidOCR()
    result, _ = engine(np.array(Image.frombytes("RGB", [img_w, img_h], pix.samples)))
    if not result:
        return ""

    scale = pdf_w / img_w
    left_lines = []
    for item in result:
        box, text, *_ = item
        x_right_pdf = max(pt[0] for pt in box) * scale
        y_top = min(pt[1] for pt in box)
        if x_right_pdf < ARTICLE_X1_MAX:
            left_lines.append((y_top, text))

    left_lines.sort(key=lambda t: t[0])
    return "\n".join(t[1] for t in left_lines)


def extract_left_column(page):
    blocks = page.get_text("blocks")
    left = [(b[1], b[4].strip()) for b in blocks if b[2] <= ARTICLE_X1_MAX and b[4].strip()]
    left.sort(key=lambda t: t[0])
    return "\n".join(t[1] for t in left)


def split_para(text):
    lines = [l for l in text.split('\n') if not is_noise(l)]
    en_lines, cn_lines, trailing_en = [], [], []
    switched = False

    for line in lines:
        s = line.strip()
        if not s:
            continue
        if not switched:
            if cn_ratio(s) > 0.35 and len(re.findall(r'[\u4e00-\u9fff]', s)) >= 5:
                switched = True
                cn_lines.append(s)
            else:
                en_lines.append(s)
        else:
            if cn_ratio(s) == 0 and re.search(r'[A-Za-z]', s) and len(s) > 5:
                trailing_en.append(s)
            else:
                if trailing_en:
                    cn_lines.extend(trailing_en)
                    trailing_en = []
                cn_lines.append(s)

    en = ' '.join(en_lines).strip()
    cn = ''.join(cn_lines).strip()
    cn = truncate_chinese(cn)
    trail = ' '.join(trailing_en).strip()
    return en, cn, trail


RIGHT_X0_MIN = 340

_SL = r'[/／]'
_PS = r'[a-z]+[.．]'
VOCAB_HEAD_RE = re.compile(
    r'^([A-Za-z][\w\-]*(?:[\s\-][A-Za-z][\w\-]*)?)'
    r'\s*' + _SL + r'([^/／]{1,50})' + _SL +
    r'\s*(' + _PS + r')\s*([\s\S]*)'
)
VOCAB_HEAD_NO_WORD_RE = re.compile(
    r'^' + _SL + r'([^/／]{1,50})' + _SL +
    r'\s*(' + _PS + r')\s*([\s\S]*)'
)
WORD_START_RE = re.compile(
    r'^[A-Za-z][\w\-]*(?:[\s\-][A-Za-z][\w\-]*)?\s*' + _SL + r'[^/／]{1,50}' + _SL + r'\s*' + _PS
)
EMBEDDED_WORD_RE = re.compile(
    r'\s+([A-Za-z][\w\-]*(?:[\s\-][A-Za-z][\w\-]*)?\s*[/／][^/／]{1,50}[/／]\s*[a-z]+[.．])'
)
EMBEDDED_WORD_RE2 = re.compile(
    r'([A-Za-z][\w\-]*(?:[\s\-][A-Za-z][\w\-]*)?\s*[/／][^/／]{1,50}[/／]\s*[a-z]+[.．])'
)
PHONETIC_START_RE = re.compile(
    r'(?<=[\u4e00-\u9fff\uff0c\uff1b\uff1a\u3002.])\s*' + _SL + r'[^/／]{1,50}' + _SL + r'\s*' + _PS
)
SECTION_HEADER_RE = re.compile(r'^(第\d+段|重点短语|文章导读|\d+/\d+)$')


def clean_spaces(text):
    text = text.replace('\n', ' ')
    text = re.sub(r'\s+', ' ', text)
    text = re.sub(r'([\u4e00-\u9fff\uff00-\uffef，。；：\u201c\u201d\u2018\u2019（）、！？])\s+([\u4e00-\u9fff\uff00-\uffef，。；：\u201c\u201d\u2018\u2019（）、！？])', r'\1\2', text)
    text = re.sub(r'([a-z])([A-Z])', r'\1 \2', text)
    text = re.sub(r'([\u4e00-\u9fff])([A-Za-z])', r'\1 \2', text)
    text = re.sub(r'([A-Za-z])([\u4e00-\u9fff])', r'\1 \2', text)
    text = re.sub(r'([,，。；！？：:;])(?=[A-Za-z\u4e00-\u9fff])', r'\1 ', text)
    
    fixes = {
        "decompositionoforganicmatter": "decomposition of organic matter",
        "microbescommunity": "microbes community",
        "numberofmuseums": "number of museums",
        "notablythe": "notably the",
        "diminishinvalue": "diminish in value",
        "diminishinsize": "diminish in size",
        "securefood": "secure food",
        "butforyears": "but for years",
        "Pawsandeffect": "Paws and effect"
    }
    for k, v in fixes.items():
        text = text.replace(k, v)
        
    return text.strip()





def clean_content(word, content):
    pattern = re.compile(
        r'(?<=[\u4e00-\u9fff])\s*' + re.escape(word) + r'\s*(?=[\u4e00-\u9fff])',
        re.IGNORECASE
    )
    content = pattern.sub('', content)
    pattern2 = re.compile(
        r'(?<=[\u4e00-\u9fff，；])\s*' + re.escape(word) + r'\s+(?=[A-Z])',
        re.IGNORECASE
    )
    content = pattern2.sub(' ', content)
    pattern3 = re.compile(
        r'(?<=[a-z])' + re.escape(word.capitalize()) + r'(?=\s)',
    )
    content = pattern3.sub('', content)
    content = re.sub(r'([\u4e00-\u9fff])([A-Za-z])', r'\1 \2', content)
    content = re.sub(r'([A-Za-z])([\u4e00-\u9fff])', r'\1 \2', content)
    content = re.sub(r'\s+', ' ', content).strip()
    return content


def parse_vocab_entry(text):
    m = VOCAB_HEAD_RE.match(text)
    if m:
        word = m.group(1).strip()
        phonetic = f"/{m.group(2).strip()}/"
        pos = m.group(3).strip().replace('．', '.')
        content = m.group(4).strip()
        content = clean_content(word, content)
        return {"word": word, "phonetic": phonetic, "pos": pos, "content": content}
    m2 = VOCAB_HEAD_NO_WORD_RE.match(text)
    if m2:
        phonetic = f"/{m2.group(1).strip()}/"
        pos = m2.group(2).strip().replace('．', '.')
        content = m2.group(3).strip()
        return {"word": "", "phonetic": phonetic, "pos": pos, "content": content}
    return None


def split_embedded_entries(text):
    parts = []
    last = 0
    for m in EMBEDDED_WORD_RE.finditer(text):
        if m.start() > 0:
            parts.append(text[last:m.start()].strip())
            last = m.start() + 1
    parts.append(text[last:].strip())
    result = []
    for p in parts:
        if p and not VOCAB_HEAD_RE.match(p):
            sub_parts = []
            sub_last = 0
            for m in EMBEDDED_WORD_RE2.finditer(p):
                if m.start() > 0:
                    sub_parts.append(p[sub_last:m.start()].strip())
                    sub_last = m.start()
            if sub_parts:
                sub_parts.append(p[sub_last:].strip())
                result.extend([sp for sp in sub_parts if sp])
            else:
                phonetic_parts = []
                phonetic_last = 0
                for m in PHONETIC_START_RE.finditer(p):
                    if m.start() > 0:
                        phonetic_parts.append(p[phonetic_last:m.start()].strip())
                        phonetic_last = m.start()
                if phonetic_parts:
                    phonetic_parts.append(p[phonetic_last:].strip())
                    result.extend([sp for sp in phonetic_parts if sp])
                else:
                    result.append(p)
        elif p:
            result.append(p)
    return result


def rows_to_vocab_entries(rows):
    entries = []
    pending = ""
    for _y, raw in rows:
        text = clean_spaces(raw)
        if not text:
            continue
        if SECTION_HEADER_RE.match(text):
            if pending:
                for seg in split_embedded_entries(pending):
                    e = parse_vocab_entry(seg)
                    if e and e.get("word"):
                        entries.append(e)
                pending = ""
            continue
        if WORD_START_RE.match(text):
            if pending:
                for seg in split_embedded_entries(pending):
                    e = parse_vocab_entry(seg)
                    if e and e.get("word"):
                        entries.append(e)
            pending = text
        elif PHONETIC_START_RE.search(text) and pending:
            m = PHONETIC_START_RE.search(text)
            before = text[:m.start()].strip()
            after = text[m.start():].strip()
            if before:
                pending += " " + before
            for seg in split_embedded_entries(pending):
                e = parse_vocab_entry(seg)
                if e and e.get("word"):
                    entries.append(e)
            pending = after
        else:
            if pending:
                pending += " " + text
    if pending:
        for seg in split_embedded_entries(pending):
            e = parse_vocab_entry(seg)
            if e and e.get("word"):
                entries.append(e)
    return entries


def extract_vocab_fitz(pdf_path):
    doc = fitz.open(str(pdf_path))
    all_entries = []
    seen = set()
    for i, page in enumerate(doc):
        raw = page.get_text().strip()
        is_image = len(raw) < 50 and page.get_images()
        if is_image:
            mat = fitz.Matrix(300 / 72, 300 / 72)
            pix = page.get_pixmap(matrix=mat, colorspace=fitz.csRGB)
            img_w, img_h = pix.width, pix.height
            scale = page.rect.width / img_w
            engine = RapidOCR()
            result, _ = engine(np.array(Image.frombytes("RGB", [img_w, img_h], pix.samples)))
            lines_dict = {}
            if result:
                for item in result:
                    box, text, *_ = item
                    x_left = min(pt[0] for pt in box) * scale
                    y_top = min(pt[1] for pt in box) * scale
                    if x_left >= RIGHT_X0_MIN and text.strip():
                        matched_y = None
                        for ky in lines_dict.keys():
                            if abs(ky - y_top) < 6:
                                matched_y = ky
                                break
                        if matched_y is None:
                            lines_dict[y_top] = [(x_left, text.strip())]
                        else:
                            lines_dict[matched_y].append((x_left, text.strip()))
            rows = []
            for ky in sorted(lines_dict.keys()):
                line_items = sorted(lines_dict[ky], key=lambda t: t[0])
                line_text = " ".join(t[1] for t in line_items)
                rows.append((ky, line_text))
        else:
            words = page.get_text("words")
            blocks_dict = {}
            for w in words:
                x0, y0, x1, y1, text, b_no, l_no, w_no = w
                if b_no not in blocks_dict:
                    blocks_dict[b_no] = {"x0": x0, "y0": y0, "lines": {}}
                else:
                    blocks_dict[b_no]["x0"] = min(blocks_dict[b_no]["x0"], x0)
                    blocks_dict[b_no]["y0"] = min(blocks_dict[b_no]["y0"], y0)
                if l_no not in blocks_dict[b_no]["lines"]:
                    blocks_dict[b_no]["lines"][l_no] = []
                blocks_dict[b_no]["lines"][l_no].append((w_no, text))
            
            rows = []
            for b_no, b_data in blocks_dict.items():
                if b_data["x0"] >= RIGHT_X0_MIN:
                    lines = []
                    for l_no in sorted(b_data["lines"].keys()):
                        line_words = sorted(b_data["lines"][l_no], key=lambda t: t[0])
                        lines.append(" ".join(t[1] for t in line_words))
                    final_text = " ".join(lines)
                    if final_text.strip():
                        rows.append((b_data["y0"], final_text.strip()))
            rows.sort(key=lambda t: t[0])

        entries = rows_to_vocab_entries(rows)
        for e in entries:
            key = e["word"].lower()
            if key not in seen:
                seen.add(key)
                all_entries.append(e)
    doc.close()
    return all_entries


def build_from_pdf(pdf_path):
    print(f"正在处理: {pdf_path.name}")

    doc = fitz.open(str(pdf_path))
    print(f"  总页数: {doc.page_count}")

    page_texts = []
    for i, page in enumerate(doc):
        raw = page.get_text().strip()
        if len(raw) < 50 and page.get_images():
            print(f"  第 {i+1} 页: 图片 -> OCR")
            text = ocr_page1(page)
        else:
            print(f"  第 {i+1} 页: 文本 -> 左栏提取")
            text = extract_left_column(page)
        page_texts.append(text)
    doc.close()

    full_text = "\n\n".join(page_texts)
    full_text = re.sub(r'\[(\d+)\]', r'【\1】', full_text)

    results = []
    first_m = re.search(r'【1】', full_text)
    title = pdf_path.stem
    if first_m:
        header = full_text[:first_m.start()]
        lines = [l.strip() for l in header.split('\n') if l.strip() and not is_noise(l)]
        for line in lines:
            if re.search(r'[A-Za-z]{5,}', line) and len(line) <= 100:
                title = line
                break

    parts = re.split(r'(?=【\d+】)', full_text)
    seen = {}
    pending_en = ""

    for part in parts:
        part = part.strip()
        m = re.match(r'(【\d+】)\s*', part)
        if not m:
            continue
        marker = m.group(1)
        num = int(re.search(r'\d+', marker).group())
        content = part[m.end():].strip()
        en, cn, trail = split_para(content)

        if pending_en:
            en = pending_en + " " + en
            pending_en = ""

        if trail:
            pending_en = trail

        if not en:
            continue

        en = marker + " " + en
        entry = {"id": f"p{num}", "type": "body", "english": en, "translation": cn}
        if num not in seen or len(en) > len(seen[num]["english"]):
            seen[num] = entry

    for num in sorted(seen.keys()):
        results.append(seen[num])

    if not title:
        title = pdf_path.stem

    glossary = extract_vocab_fitz(pdf_path)

    seen_words = set()
    unique_glossary = []
    for g in glossary:
        if g['word'].lower() not in seen_words:
            seen_words.add(g['word'].lower())
            unique_glossary.append(g)

    article_id = "article_" + str(abs(hash(pdf_path.name)))[:12]
    from datetime import datetime, timezone

    return {
        "id": article_id,
        "title": title,
        "importedAt": datetime.now(timezone.utc).isoformat(),
        "source": {"docx": None, "pdf": pdf_path.name},
        "sections": results,
        "glossary": unique_glossary,
    }


def main():
    parser = argparse.ArgumentParser(description="PDF 预处理脚本")
    parser.add_argument("--pdf", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()

    if not args.pdf.exists():
        print(f"错误: 找不到 {args.pdf}")
        sys.exit(1)

    article = build_from_pdf(args.pdf)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(article, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\n  段落: {len(article['sections'])}")
    print(f"  词表: {len(article['glossary'])}")
    print(f"  已保存: {args.out}")


if __name__ == "__main__":
    main()
