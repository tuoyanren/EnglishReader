import json
import sqlite3
import subprocess
import os
import shutil
from pathlib import Path
from typing import List, Optional
from pydantic import BaseModel
from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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

@app.on_event("startup")
def startup_event():
    init_db()

@app.get("/api/articles")
def get_articles():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    c.execute("SELECT * FROM articles ORDER BY imported_at DESC")
    articles = [dict(row) for row in c.fetchall()]
    
    for art in articles:
        c.execute("SELECT COUNT(*) FROM glossary WHERE article_id=?", (art["id"],))
        art["glossary_count"] = c.fetchone()[0]
        
    conn.close()
    return articles

@app.get("/api/articles/{article_id}")
def get_article(article_id: str):
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    
    c.execute("SELECT * FROM articles WHERE id=?", (article_id,))
    article = c.fetchone()
    if not article:
        conn.close()
        raise HTTPException(status_code=404, detail="Article not found")
        
    article = dict(article)
    
    c.execute("SELECT * FROM sections WHERE article_id=? ORDER BY section_index", (article_id,))
    article["sections"] = [dict(row) for row in c.fetchall()]
    
    c.execute("SELECT * FROM glossary WHERE article_id=?", (article_id,))
    article["glossary"] = [dict(row) for row in c.fetchall()]
    
    conn.close()
    return article

@app.post("/api/upload")
async def upload_pdf(file: UploadFile = File(...)):
    if not file.filename.endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files are supported")
        
    pdf_dir = Path("../pdf")
    pdf_dir.mkdir(exist_ok=True)
    pdf_path = pdf_dir / file.filename
    
    with open(pdf_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
        
    data_dir = Path("../data")
    data_dir.mkdir(exist_ok=True)
    json_path = data_dir / (pdf_path.stem + ".json")
    
    script_path = Path("../scripts/build_from_pdf.py")
    result = subprocess.run(
        ["python", "-X", "utf8", str(script_path), "--pdf", str(pdf_path), "--out", str(json_path)],
        cwd=str(Path("..").resolve()),
        capture_output=True,
        text=True
    )
    
    if result.returncode != 0:
        raise HTTPException(status_code=500, detail=f"PDF Parsing Failed: {result.stderr}")
        
    if not json_path.exists():
         raise HTTPException(status_code=500, detail="Parsed JSON not found")
         
    with open(json_path, "r", encoding="utf-8") as f:
        article_data = json.load(f)
        
    # Import into DB
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("DELETE FROM articles WHERE id=?", (article_data["id"],))
    
    c.execute("INSERT INTO articles (id, title, imported_at, source_pdf) VALUES (?, ?, ?, ?)",
              (article_data["id"], article_data["title"], article_data.get("importedAt", datetime.now().isoformat()), str(pdf_path)))
              
    for i, sec in enumerate(article_data["sections"]):
        c.execute("INSERT INTO sections (id, article_id, section_index, english_text, translation_text) VALUES (?, ?, ?, ?, ?)",
                  (sec["id"], article_data["id"], i, sec.get("english", ""), sec.get("translation", "")))
                  
    for gl in article_data["glossary"]:
        c.execute("INSERT INTO glossary (article_id, word, phonetic, pos, content) VALUES (?, ?, ?, ?, ?)",
                  (article_data["id"], gl.get("word", ""), gl.get("phonetic", ""), gl.get("pos", ""), gl.get("content", "")))
                  
    conn.commit()
    conn.close()
    
    return {"status": "success", "article_id": article_data["id"]}

class Favorite(BaseModel):
    word: str
    definition: str
    article_id: str
    section_id: str
    context_text: str
    saved_at: str

@app.post("/api/favorites/sync")
def sync_favorites(favorites: List[Favorite]):
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    for fav in favorites:
        c.execute("INSERT OR REPLACE INTO favorites (word, definition, article_id, section_id, context_text, saved_at) VALUES (?, ?, ?, ?, ?, ?)",
                  (fav.word, fav.definition, fav.article_id, fav.section_id, fav.context_text, fav.saved_at))
    conn.commit()
    conn.close()
    return {"status": "success"}

@app.get("/api/favorites")
def get_favorites():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    c.execute("SELECT * FROM favorites ORDER BY saved_at DESC")
    favs = [dict(row) for row in c.fetchall()]
    conn.close()
    return favs
