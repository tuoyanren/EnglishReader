import argparse
import hashlib
import json
import re
import zipfile
from html import unescape
from pathlib import Path
from xml.etree import ElementTree as ET

from pypdf import PdfReader


WORD_NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


def read_docx_paragraphs(path: Path) -> list[str]:
    with zipfile.ZipFile(path) as docx:
        xml = docx.read("word/document.xml")

    root = ET.fromstring(xml)
    paragraphs: list[str] = []
    for paragraph in root.findall(".//w:p", WORD_NS):
        parts = []
        for text in paragraph.findall(".//w:t", WORD_NS):
            if text.text:
                parts.append(text.text)
        value = normalize_space("".join(parts))
        if value:
            paragraphs.append(value)
    return paragraphs


def normalize_space(value: str) -> str:
    return re.sub(r"\s+", " ", unescape(value)).strip()


def cjk_ratio(value: str) -> float:
    chars = [char for char in value if not char.isspace()]
    if not chars:
        return 0.0
    cjk = sum(1 for char in chars if "\u4e00" <= char <= "\u9fff")
    return cjk / len(chars)


def looks_english(value: str) -> bool:
    letters = len(re.findall(r"[A-Za-z]", value))
    return letters >= 8 and cjk_ratio(value) < 0.25


def looks_chinese(value: str) -> bool:
    return cjk_ratio(value) >= 0.25


def pair_sections(paragraphs: list[str]) -> list[dict]:
    sections = []
    index = 0
    section_id = 1
    while index < len(paragraphs):
        current = paragraphs[index]
        if not looks_english(current):
            index += 1
            continue

        translation = ""
        next_index = index + 1
        if next_index < len(paragraphs) and looks_chinese(paragraphs[next_index]):
            translation = paragraphs[next_index]
            index = next_index + 1
        else:
            index += 1

        sections.append(
            {
                "id": f"p{section_id}",
                "english": current,
                "translation": translation,
            }
        )
        section_id += 1
    return sections


def read_pdf_lines(path: Path) -> list[tuple[int, str]]:
    reader = PdfReader(str(path))
    lines: list[tuple[int, str]] = []
    for page_index, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for raw_line in text.splitlines():
            line = normalize_space(raw_line)
            if line:
                lines.append((page_index, line))
    return lines


# Common English words that should never appear in a glossary
_STOPWORDS = {
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
    "have", "has", "had", "do", "does", "did", "will", "would", "shall",
    "should", "may", "might", "can", "could", "must", "to", "of", "in",
    "for", "on", "with", "at", "by", "from", "up", "about", "into",
    "through", "during", "before", "after", "above", "below", "between",
    "out", "off", "over", "under", "again", "further", "then", "once",
    "here", "there", "when", "where", "why", "how", "all", "both", "each",
    "few", "more", "most", "other", "some", "such", "no", "nor", "not",
    "only", "own", "same", "so", "than", "too", "very", "just", "because",
    "but", "and", "or", "if", "while", "that", "this", "these", "those",
    "it", "its", "he", "she", "his", "her", "they", "their", "them", "we",
    "our", "you", "your", "who", "whom", "which", "what", "my",
    # Common verbs / words unlikely to be in a specialized glossary
    "said", "says", "also", "many", "much", "well", "even", "still",
    "new", "old", "big", "large", "small", "long", "end", "set",
    "get", "got", "put", "let", "say", "go", "went", "come", "came",
    "take", "took", "make", "made", "see", "saw", "know", "knew",
    "think", "thought", "give", "gave", "use", "used", "find", "found",
    "tell", "told", "ask", "asked", "work", "seem", "feel", "try",
    "leave", "call", "keep", "last", "run", "start", "turn", "show",
    "hear", "play", "move", "live", "believe", "bring", "happen",
    "write", "provide", "sit", "stand", "lose", "pay", "meet", "include",
    "continue", "learn", "change", "lead", "understand", "watch",
    "follow", "stop", "create", "speak", "read", "allow", "add", "grow",
    "open", "walk", "win", "offer", "remember", "love", "consider",
    "appear", "buy", "wait", "serve", "die", "send", "expect", "build",
    "stay", "fall", "cut", "reach", "kill", "remain", "like",
    # Words from example sentences that might start a line
    "east", "west", "north", "south", "company", "team", "power",
    "products", "cameras", "vehicles", "learning", "complex", "base",
    "stars", "impact", "concert", "cream", "factory", "driver", "fought",
    "decided", "economic", "transport", "cyber", "resolution", "conventional",
    "hanging", "technological", "funding", "boosted",
}


def extract_glossary(lines: list[tuple[int, str]]) -> list[dict]:
    glossary = []
    seen = set()

    # Matches common magazine glossary rows:
    # word 解释
    # word /phonetic/ 解释
    # word [phonetic] 解释
    pattern = re.compile(
        r"^([A-Za-z][A-Za-z''-]{1,30})(?:\s+(?:/[^/]+/|\[[^\]]+\]))?\s+(.{2,})$"
    )

    # Part-of-speech markers that signal a real glossary entry
    pos_pattern = re.compile(
        r"^(?:n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|phrasal|名词|动词|形容词|副词)"
    )

    for page_number, line in lines:
        match = pattern.match(line)
        if not match:
            continue

        word = match.group(1).strip(" ''-").lower()
        definition = match.group(2).strip()

        # Skip stopwords and very short words
        if word in _STOPWORDS or word in seen:
            continue
        if len(word) < 3:
            continue

        # Must contain Chinese characters
        if not re.search(r"[\u4e00-\u9fff]", definition):
            continue
        if len(definition) > 180:
            continue

        # Prefer definitions that start with a POS tag or have high CJK ratio
        has_pos = bool(pos_pattern.match(definition))
        def_cjk = cjk_ratio(definition)
        if not has_pos and def_cjk < 0.15:
            continue

        seen.add(word)
        glossary.append(
            {
                "word": word,
                "definition": definition,
                "sourcePage": page_number,
            }
        )

    return glossary


def build_article(docx_path: Path, pdf_path: Path) -> dict:
    paragraphs = read_docx_paragraphs(docx_path)
    sections = pair_sections(paragraphs)
    glossary = extract_glossary(read_pdf_lines(pdf_path))

    title = docx_path.stem
    for paragraph in paragraphs:
        if looks_english(paragraph) and len(paragraph) <= 80:
            title = paragraph
            break

    # Generate a stable ID from file names
    id_source = f"{docx_path.name}|{pdf_path.name}"
    article_id = "article_" + hashlib.md5(id_source.encode()).hexdigest()[:12]

    from datetime import datetime, timezone
    imported_at = datetime.now(timezone.utc).isoformat()

    return {
        "id": article_id,
        "title": title,
        "importedAt": imported_at,
        "source": {
            "docx": str(docx_path),
            "pdf": str(pdf_path),
        },
        "sections": sections,
        "glossary": glossary,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build reading JSON from DOCX and PDF.")
    parser.add_argument("--docx", required=True, type=Path)
    parser.add_argument("--pdf", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()

    if not args.docx.exists():
        raise FileNotFoundError(f"DOCX not found: {args.docx}")
    if not args.pdf.exists():
        raise FileNotFoundError(f"PDF not found: {args.pdf}")

    article = build_article(args.docx, args.pdf)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(article, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Wrote {args.out}")
    print(f"Sections: {len(article['sections'])}")
    print(f"Glossary words: {len(article['glossary'])}")


if __name__ == "__main__":
    main()
