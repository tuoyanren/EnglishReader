import json
import sqlite3
from pathlib import Path
from datetime import datetime

DB_PATH = Path("english_reader.db")

def init_db():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.executescript("""
    CREATE TABLE IF NOT EXISTS articles (
        id TEXT PRIMARY KEY,
        title TEXT,
        imported_at TEXT,
        source_pdf TEXT
    );
    CREATE TABLE IF NOT EXISTS sections (
        id TEXT,
        article_id TEXT,
        section_index INTEGER,
        english_text TEXT,
        translation_text TEXT,
        PRIMARY KEY (article_id, id),
        FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS glossary (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        article_id TEXT,
        word TEXT,
        phonetic TEXT,
        pos TEXT,
        content TEXT,
        FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS favorites (
        word TEXT PRIMARY KEY,
        definition TEXT,
        article_id TEXT,
        section_id TEXT,
        context_text TEXT,
        saved_at TEXT
    );
    """)
    conn.commit()
    conn.close()

def seed():
    init_db()
    data_dir = Path("../data")
    if not data_dir.exists():
        print("Data directory not found.")
        return

    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    for json_path in data_dir.glob("*.json"):
        if json_path.name in ["test.json", "test_output.json", "article.json", "sample-article.json"]:
            continue
            
        print(f"Importing {json_path.name}...")
        try:
            with open(json_path, "r", encoding="utf-8") as f:
                article_data = json.load(f)
                
            c.execute("SELECT id FROM articles WHERE id=?", (article_data["id"],))
            if c.fetchone():
                print(f"  Skipped (already exists)")
                continue

            c.execute("INSERT INTO articles (id, title, imported_at, source_pdf) VALUES (?, ?, ?, ?)",
                      (article_data["id"], article_data["title"], article_data.get("importedAt", datetime.now().isoformat()), article_data.get("source", {}).get("pdf", "")))
                      
            for i, sec in enumerate(article_data["sections"]):
                c.execute("INSERT INTO sections (id, article_id, section_index, english_text, translation_text) VALUES (?, ?, ?, ?, ?)",
                          (sec["id"], article_data["id"], i, sec.get("english", ""), sec.get("translation", "")))
                          
            for gl in article_data.get("glossary", []):
                c.execute("INSERT INTO glossary (article_id, word, phonetic, pos, content) VALUES (?, ?, ?, ?, ?)",
                          (article_data["id"], gl.get("word", ""), gl.get("phonetic", ""), gl.get("pos", ""), gl.get("content", "")))
                          
            print("  Imported successfully")
        except Exception as e:
            print(f"  Error: {e}")
            
    conn.commit()
    conn.close()
    print("Database seeded.")

if __name__ == "__main__":
    seed()
