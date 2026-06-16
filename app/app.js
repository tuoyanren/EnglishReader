/* ========================================================================
   英语精读阅读器 — Main Application
   Supports importing JSON / DOCX+PDF / DOCX-only directly in the browser.
   ======================================================================== */

// ======================== DATA STORE ========================

const Store = {
  _key: (name) => `reader:${name}`,

  getArticles() {
    try {
      return JSON.parse(localStorage.getItem(this._key('articles')) || '{}');
    } catch { return {}; }
  },

  getArticle(id) {
    return this.getArticles()[id] || null;
  },

  saveArticle(article) {
    const all = this.getArticles();
    all[article.id] = article;
    localStorage.setItem(this._key('articles'), JSON.stringify(all));
  },

  deleteArticle(id) {
    const all = this.getArticles();
    delete all[id];
    localStorage.setItem(this._key('articles'), JSON.stringify(all));
    const progress = this.getAllProgress();
    delete progress[id];
    localStorage.setItem(this._key('progress'), JSON.stringify(progress));
  },

  getAllProgress() {
    try {
      return JSON.parse(localStorage.getItem(this._key('progress')) || '{}');
    } catch { return {}; }
  },

  getProgress(articleId) {
    return this.getAllProgress()[articleId] || null;
  },

  saveProgress(articleId, data) {
    const all = this.getAllProgress();
    all[articleId] = { ...data, updatedAt: new Date().toISOString() };
    localStorage.setItem(this._key('progress'), JSON.stringify(all));
  },

  getFavorites() {
    try {
      return JSON.parse(localStorage.getItem(this._key('favorites')) || '{}');
    } catch { return {}; }
  },

  saveFavorites(favorites) {
    localStorage.setItem(this._key('favorites'), JSON.stringify(favorites));
  },

  getFavoriteCount(articleId) {
    const fav = this.getFavorites();
    return Object.values(fav).filter(f => f.articleId === articleId).length;
  }
};


// ======================== APP STATE ========================

const state = {
  currentView: 'bookshelf',
  currentArticleId: null,
  article: null,
  glossary: new Map(),
  favorites: Store.getFavorites(),
  activeWord: null,
  activeSection: null,
  progressObserver: null,
  _progressTimer: null,
  // Import state for two-step DOCX+PDF selection
  _pendingDocxFile: null,
};


// ======================== DOM REFS ========================

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const dom = {
  bookshelfView: $('#bookshelfView'),
  readerView: $('#readerView'),
  vocabView: $('#vocabView'),
  bookshelf: $('#bookshelf'),
  importBtn: $('#importBtn'),
  fileInputJson: $('#fileInputJson'),
  fileInputDocx: $('#fileInputDocx'),
  fileInputPdf: $('#fileInputPdf'),
  fileInputDocxOnly: $('#fileInputDocxOnly'),
  backButton: $('#backButton'),
  articleTitle: $('#articleTitle'),
  progressText: $('#progressText'),
  progressBar: $('#progressBar'),
  reader: $('#reader'),
  vocabSearch: $('#vocabSearch'),
  vocabStats: $('#vocabStats'),
  vocabFullList: $('#vocabFullList'),
  wordBackdrop: $('#wordBackdrop'),
  wordSheet: $('#wordSheet'),
  wordTitle: $('#wordTitle'),
  wordDefinition: $('#wordDefinition'),
  wordContext: $('#wordContext'),
  favoriteWord: $('#favoriteWord'),
  closeWord: $('#closeWord'),
  bottomNav: $('#bottomNav'),
  navBookshelf: $('#navBookshelf'),
  navVocab: $('#navVocab'),
  // Import modal
  importBackdrop: $('#importBackdrop'),
  importModal: $('#importModal'),
  importModalClose: $('#importModalClose'),
  importJsonOption: $('#importJsonOption'),
  importDocxPdfOption: $('#importDocxPdfOption'),
  importDocxOnlyOption: $('#importDocxOnlyOption'),
  // Parsing progress
  parseBackdrop: $('#parseBackdrop'),
  parseTitle: $('#parseTitle'),
  parseDesc: $('#parseDesc'),
  // Confirm
  confirmBackdrop: $('#confirmBackdrop'),
  confirmTitle: $('#confirmTitle'),
  confirmDesc: $('#confirmDesc'),
  confirmCancel: $('#confirmCancel'),
  confirmOk: $('#confirmOk'),
  toast: $('#toast'),
};


// ======================== INIT ========================

async function init() {
  // Configure PDF.js worker
  if (typeof pdfjsLib !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }
  await ensureSampleData();
  navigateTo('bookshelf');
  bindGlobalEvents();
}

async function ensureSampleData() {
  const articles = Store.getArticles();
  if (Object.keys(articles).length > 0) return;

  try {
    for (const url of ['../data/article.json', '../data/sample-article.json']) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (!data.id) data.id = 'sample_' + Date.now();
          if (!data.importedAt) data.importedAt = new Date().toISOString();
          Store.saveArticle(data);
          return;
        }
      } catch { /* try next */ }
    }
  } catch { /* no sample available */ }

  Store.saveArticle(createFallbackSample());
}

function createFallbackSample() {
  return {
    id: 'sample_fallback',
    title: 'Welcome to Deep Reader',
    importedAt: new Date().toISOString(),
    sections: [
      { id: 'p1', english: 'Reading on a phone should feel focused, fluid, and easy to continue after a short break.', translation: '在手机上阅读应该专注、流畅，并且在短暂休息后也容易继续。' },
      { id: 'p2', english: 'When a glossary word appears in the passage, the app highlights it and keeps the explanation one tap away.', translation: '当词表单词出现在文章中时，应用会标出它，并让解释可以一键查看。' },
      { id: 'p3', english: 'The translation remains hidden by default, so learners can test their understanding before opening it.', translation: '翻译默认隐藏，因此学习者可以先检验自己的理解，再打开译文。' }
    ],
    glossary: [
      { word: 'focused', definition: 'adj. 注意力集中的；目标明确的' },
      { word: 'fluid', definition: 'adj. 流畅的；自然顺滑的' },
      { word: 'glossary', definition: 'n. 词汇表；术语表' },
      { word: 'highlights', definition: 'v. 标出；突出显示' }
    ]
  };
}


// ======================== ROUTING ========================

function navigateTo(view, params = {}) {
  dom.bookshelfView.classList.remove('active-view');
  dom.readerView.classList.remove('active-view');
  dom.vocabView.classList.remove('active-view');

  dom.navBookshelf.classList.remove('active');
  dom.navVocab.classList.remove('active');

  dom.importBtn.hidden = (view !== 'bookshelf');
  dom.bottomNav.hidden = (view === 'reader');

  state.currentView = view;

  switch (view) {
    case 'bookshelf':
      dom.bookshelfView.classList.add('active-view');
      dom.navBookshelf.classList.add('active');
      renderBookshelf();
      break;
    case 'reader':
      dom.readerView.classList.add('active-view');
      openArticle(params.articleId);
      break;
    case 'vocabulary':
      dom.vocabView.classList.add('active-view');
      dom.navVocab.classList.add('active');
      renderVocabulary();
      break;
  }
}


// ======================== GLOBAL EVENTS ========================

function bindGlobalEvents() {
  dom.navBookshelf.addEventListener('click', () => navigateTo('bookshelf'));
  dom.navVocab.addEventListener('click', () => navigateTo('vocabulary'));

  // FAB opens import modal
  dom.importBtn.addEventListener('click', () => openImportModal());
  dom.importModalClose.addEventListener('click', closeImportModal);
  dom.importBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.importBackdrop) closeImportModal();
  });

  // Import option handlers
  dom.importJsonOption.addEventListener('click', () => {
    closeImportModal();
    dom.fileInputJson.value = '';
    dom.fileInputJson.click();
  });

  dom.importDocxPdfOption.addEventListener('click', () => {
    closeImportModal();
    state._pendingDocxFile = null;
    // Step 1: pick DOCX
    showToast('请先选择 DOCX 正文文件');
    dom.fileInputDocx.value = '';
    dom.fileInputDocx.click();
  });

  dom.importDocxOnlyOption.addEventListener('click', () => {
    closeImportModal();
    dom.fileInputDocxOnly.value = '';
    dom.fileInputDocxOnly.click();
  });

  // File input handlers
  dom.fileInputJson.addEventListener('change', handleJsonImport);
  dom.fileInputDocx.addEventListener('change', handleDocxSelected);
  dom.fileInputPdf.addEventListener('change', handlePdfSelectedWithDocx);
  dom.fileInputDocxOnly.addEventListener('change', handleDocxOnlyImport);

  // Reader back
  dom.backButton.addEventListener('click', () => navigateTo('bookshelf'));

  // Word sheet
  dom.closeWord.addEventListener('click', closeWordSheet);
  dom.wordBackdrop.addEventListener('click', closeWordSheet);
  dom.favoriteWord.addEventListener('click', toggleFavorite);

  // Confirm dialog
  dom.confirmCancel.addEventListener('click', closeConfirm);

  // Vocab search
  dom.vocabSearch.addEventListener('input', renderVocabulary);
}


// ======================== IMPORT MODAL ========================

function openImportModal() {
  dom.importBackdrop.hidden = false;
  requestAnimationFrame(() => dom.importModal.classList.add('is-open'));
}

function closeImportModal() {
  dom.importModal.classList.remove('is-open');
  setTimeout(() => { dom.importBackdrop.hidden = true; }, 300);
}


// ======================== PARSING PROGRESS ========================

function showParseProgress(title, desc) {
  dom.parseTitle.textContent = title;
  dom.parseDesc.textContent = desc;
  dom.parseBackdrop.hidden = false;
}

function hideParseProgress() {
  dom.parseBackdrop.hidden = true;
}


// ======================== JSON IMPORT ========================

async function handleJsonImport(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  let importedCount = 0;

  for (const file of files) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data.sections || !Array.isArray(data.sections)) {
        showToast(`「${file.name}」格式不正确`);
        continue;
      }

      if (!data.id) data.id = 'import_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      if (!data.importedAt) data.importedAt = new Date().toISOString();
      if (!data.glossary) data.glossary = [];

      Store.saveArticle(data);
      importedCount++;
    } catch {
      showToast(`「${file.name}」解析失败，请确认文件格式正确`);
    }
  }

  e.target.value = '';

  if (importedCount > 0) {
    showToast(`✅ 成功导入 ${importedCount} 篇文章`);
    renderBookshelf();
  }
}


// ======================== DOCX + PDF IMPORT ========================

// Step 1: User selected the DOCX file. Save it and ask for PDF.
async function handleDocxSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  state._pendingDocxFile = file;
  showToast('DOCX 已选择，请再选择对应的 PDF 词汇文件');
  dom.fileInputPdf.value = '';
  dom.fileInputPdf.click();
}

// Step 2: User selected the PDF. Now parse both together.
async function handlePdfSelectedWithDocx(e) {
  const pdfFile = e.target.files?.[0];
  e.target.value = '';
  const docxFile = state._pendingDocxFile;
  state._pendingDocxFile = null;

  if (!pdfFile || !docxFile) {
    showToast('文件选择不完整，请重试');
    return;
  }

  showParseProgress('正在解析文件…', `处理: ${docxFile.name} + ${pdfFile.name}`);

  try {
    const sections = await parseDocx(docxFile);
    const glossary = await parsePdfGlossary(pdfFile);
    const title = extractTitle(docxFile.name, sections);
    const article = buildArticleObject(title, sections, glossary, docxFile.name, pdfFile.name);

    Store.saveArticle(article);
    hideParseProgress();
    showToast(`✅ 导入成功：${sections.length} 段 / ${glossary.length} 个词汇`);
    renderBookshelf();
  } catch (err) {
    hideParseProgress();
    console.error('Parse error:', err);
    showToast(`❌ 解析失败：${err.message || '请检查文件是否损坏'}`);
  }
}

// DOCX only — no glossary
async function handleDocxOnlyImport(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  showParseProgress('正在解析 DOCX…', `处理: ${file.name}`);

  try {
    const sections = await parseDocx(file);
    const title = extractTitle(file.name, sections);
    const article = buildArticleObject(title, sections, [], file.name, null);

    Store.saveArticle(article);
    hideParseProgress();
    showToast(`✅ 导入成功：${sections.length} 段（无词表）`);
    renderBookshelf();
  } catch (err) {
    hideParseProgress();
    console.error('DOCX parse error:', err);
    showToast(`❌ DOCX 解析失败：${err.message || '请检查文件是否损坏'}`);
  }
}


// ======================== DOCX PARSER (browser-side) ========================

async function parseDocx(file) {
  if (typeof JSZip === 'undefined') {
    throw new Error('JSZip 库未加载，请检查网络连接后刷新页面');
  }

  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) throw new Error('不是有效的 DOCX 文件（缺少 document.xml）');

  const xmlText = await xmlFile.async('text');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  // Extract all paragraphs
  const rawParagraphs = [];
  const wNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const paragraphNodes = doc.getElementsByTagNameNS(wNS, 'p');

  for (const pNode of paragraphNodes) {
    const textNodes = pNode.getElementsByTagNameNS(wNS, 't');
    let text = '';
    for (const t of textNodes) {
      text += t.textContent || '';
    }
    text = normalizeSpace(text);
    if (text) rawParagraphs.push(text);
  }

  // Pair English paragraphs with Chinese translations
  return pairSections(rawParagraphs);
}

function normalizeSpace(str) {
  return str.replace(/\s+/g, ' ').trim();
}

function looksEnglish(str) {
  const letters = (str.match(/[A-Za-z]/g) || []).length;
  return letters >= 8 && cjkRatio(str) < 0.25;
}

function looksChinese(str) {
  return cjkRatio(str) >= 0.25;
}

function cjkRatio(str) {
  const chars = str.replace(/\s/g, '');
  if (!chars.length) return 0;
  const cjk = (chars.match(/[\u4e00-\u9fff]/g) || []).length;
  return cjk / chars.length;
}

function pairSections(paragraphs) {
  const sections = [];
  let i = 0;
  let sectionId = 1;

  while (i < paragraphs.length) {
    const current = paragraphs[i];
    if (!looksEnglish(current)) {
      i++;
      continue;
    }

    let translation = '';
    if (i + 1 < paragraphs.length && looksChinese(paragraphs[i + 1])) {
      translation = paragraphs[i + 1];
      i += 2;
    } else {
      i++;
    }

    sections.push({ id: `p${sectionId++}`, english: current, translation });
  }

  return sections;
}


// ======================== PDF GLOSSARY PARSER (browser-side) ========================

// Common English words that should never appear in a glossary
const STOPWORDS = new Set([
  'the','a','an','is','are','was','were','be','been','being',
  'have','has','had','do','does','did','will','would','shall',
  'should','may','might','can','could','must','to','of','in',
  'for','on','with','at','by','from','up','about','into',
  'through','during','before','after','above','below','between',
  'out','off','over','under','again','further','then','once',
  'here','there','when','where','why','how','all','both','each',
  'few','more','most','other','some','such','no','nor','not',
  'only','own','same','so','than','too','very','just','because',
  'but','and','or','if','while','that','this','these','those',
  'it','its','he','she','his','her','they','their','them','we',
  'our','you','your','who','whom','which','what','my',
  'said','says','also','many','much','well','even','still',
  'new','old','big','large','small','long','end','set',
  'get','got','put','let','say','go','went','come','came',
  'take','took','make','made','see','saw','know','knew',
  'think','thought','give','gave','use','used','find','found',
  'tell','told','ask','asked','work','seem','feel','try',
  'leave','call','keep','last','run','start','turn','show',
  'hear','play','move','live','believe','bring','happen',
  'write','provide','sit','stand','lose','pay','meet','include',
  'continue','learn','change','lead','understand','watch',
  'follow','stop','create','speak','read','allow','add','grow',
  'open','walk','win','offer','remember','love','consider',
  'appear','buy','wait','serve','die','send','expect','build',
  'stay','fall','cut','reach','kill','remain','like',
]);

async function parsePdfGlossary(file) {
  if (typeof pdfjsLib === 'undefined') {
    throw new Error('PDF.js 库未加载，请检查网络连接后刷新页面');
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;

  const allLines = [];
  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    // Reconstruct lines by grouping text items with similar Y positions
    const lineMap = new Map();
    for (const item of textContent.items) {
      if (!item.str) continue;
      // Round Y coordinate to group items on the same line
      const y = Math.round(item.transform[5]);
      if (!lineMap.has(y)) lineMap.set(y, []);
      lineMap.get(y).push({ x: item.transform[4], str: item.str });
    }
    // Sort by Y descending (top to bottom), then by X for each line
    const sortedYs = [...lineMap.keys()].sort((a, b) => b - a);
    for (const y of sortedYs) {
      const items = lineMap.get(y).sort((a, b) => a.x - b.x);
      const lineText = normalizeSpace(items.map(i => i.str).join(' '));
      if (lineText) allLines.push({ page: pageNum, text: lineText });
    }
  }

  return extractGlossaryFromLines(allLines);
}

function extractGlossaryFromLines(lines) {
  const glossary = [];
  const seen = new Set();

  // Matches: "word 解释", "word /phonetic/ 解释", "word [phonetic] 解释"
  const pattern = /^([A-Za-z][A-Za-z''\-]{1,30})(?:\s+(?:\/[^/]+\/|\[[^\]]+\]))?\s+(.{2,})$/;
  // Part-of-speech markers
  const posPattern = /^(?:n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|phrasal|名词|动词|形容词|副词)/;

  for (const { page, text } of lines) {
    const match = pattern.exec(text);
    if (!match) continue;

    const word = match[1].replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase();
    const definition = match[2].trim();

    if (!word || word.length < 3) continue;
    if (STOPWORDS.has(word) || seen.has(word)) continue;

    // Must contain Chinese characters
    if (!/[\u4e00-\u9fff]/.test(definition)) continue;
    if (definition.length > 200) continue;

    // Must have POS tag or sufficient CJK ratio
    const hasPOS = posPattern.test(definition);
    const defCJK = cjkRatio(definition);
    if (!hasPOS && defCJK < 0.15) continue;

    seen.add(word);
    glossary.push({ word, definition, sourcePage: page });
  }

  return glossary;
}


// ======================== ARTICLE BUILDER ========================

function buildArticleObject(title, sections, glossary, docxName, pdfName) {
  // Generate stable ID from file names
  const idSource = `${docxName}|${pdfName || ''}`;
  const articleId = 'article_' + simpleHash(idSource);

  return {
    id: articleId,
    title,
    importedAt: new Date().toISOString(),
    source: { docx: docxName, pdf: pdfName || null },
    sections,
    glossary,
  };
}

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return (hash >>> 0).toString(16).slice(0, 12);
}

function extractTitle(filename, sections) {
  // Try to find a short English title from first sections
  for (const section of sections.slice(0, 5)) {
    const text = section.english.trim();
    if (text.length >= 5 && text.length <= 100) {
      return text;
    }
  }
  // Fall back to filename without extension
  return filename.replace(/\.[^.]+$/, '');
}


// ======================== BOOKSHELF ========================

function renderBookshelf() {
  const articles = Store.getArticles();
  const sorted = Object.values(articles).sort(
    (a, b) => (b.importedAt || '').localeCompare(a.importedAt || '')
  );

  dom.bookshelf.replaceChildren();

  if (sorted.length === 0) {
    dom.bookshelf.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📚</div>
        <div class="empty-title">书架空空如也</div>
        <div class="empty-desc">点击右下角 <strong>+</strong> 按钮<br>可导入 PDF、DOCX 或 JSON 文件</div>
      </div>
    `;
    return;
  }

  const header = document.createElement('div');
  header.className = 'bookshelf-header';
  header.innerHTML = `<h2>${sorted.length} 篇文章</h2>`;
  dom.bookshelf.append(header);

  const grid = document.createElement('div');
  grid.className = 'article-grid';

  sorted.forEach((article) => {
    const progress = Store.getProgress(article.id);
    const totalSections = article.sections ? article.sections.length : 0;
    const readSections = progress ? progress.lastSectionIndex + 1 : 0;
    const pct = totalSections > 0 ? Math.round((readSections / totalSections) * 100) : 0;
    const favCount = Store.getFavoriteCount(article.id);
    const glossaryCount = article.glossary ? article.glossary.length : 0;

    const card = document.createElement('div');
    card.className = 'article-card';
    card.innerHTML = `
      <div class="card-title">${escapeHtml(article.title || '未命名文章')}</div>
      <div class="card-meta">
        <span class="card-meta-item">📅 ${formatDate(article.importedAt)}</span>
        <span class="card-meta-item">📝 ${glossaryCount} 词</span>
        ${favCount > 0 ? `<span class="card-meta-item">⭐ ${favCount} 收藏</span>` : ''}
      </div>
      <div class="card-progress">
        <div class="card-progress-bar">
          <div class="card-progress-fill" style="width: ${pct}%"></div>
        </div>
        <div class="card-progress-pct">${pct > 0 ? pct + '%' : ''}</div>
      </div>
      <button class="card-delete-btn" data-delete-id="${article.id}" title="删除文章">✕</button>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-delete-btn')) return;
      navigateTo('reader', { articleId: article.id });
    });

    const deleteBtn = card.querySelector('.card-delete-btn');
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showConfirm(
        '确认删除',
        `删除「${article.title}」后无法恢复，确定要删除吗？`,
        () => {
          Store.deleteArticle(article.id);
          showToast('已删除');
          renderBookshelf();
        }
      );
    });

    grid.append(card);
  });

  dom.bookshelf.append(grid);
}


// ======================== READER ========================

function openArticle(articleId) {
  const article = Store.getArticle(articleId);
  if (!article) {
    showToast('文章未找到');
    navigateTo('bookshelf');
    return;
  }

  state.currentArticleId = articleId;
  state.article = article;
  state.glossary = new Map(
    (article.glossary || []).map(entry => [normalizeWord(entry.word), entry])
  );

  renderReader();
  restoreProgress();
  startProgressTracking();
}

function renderReader() {
  dom.articleTitle.textContent = state.article.title || '未命名文章';
  dom.reader.replaceChildren();

  state.article.sections.forEach((section, index) => {
    const el = document.createElement('section');
    el.className = 'paragraph';
    el.id = section.id;
    el.dataset.index = index;

    const p = document.createElement('p');
    p.className = 'paragraph-text';
    p.append(...renderWords(section.english, section));

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'translation-toggle';
    toggleBtn.type = 'button';
    toggleBtn.innerHTML = `
      <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
      <span>展开翻译</span>
    `;

    const translation = document.createElement('p');
    translation.className = 'translation';
    translation.textContent = section.translation || '暂无对应翻译';
    translation.hidden = true;

    toggleBtn.addEventListener('click', () => {
      const isOpen = !translation.hidden;
      translation.hidden = isOpen;
      toggleBtn.querySelector('span').textContent = isOpen ? '展开翻译' : '收起翻译';
      toggleBtn.classList.toggle('is-open', !isOpen);
    });

    el.append(p, toggleBtn, translation);
    dom.reader.append(el);
  });
}

function renderWords(text, section) {
  const parts = text.split(/(\b[A-Za-z][A-Za-z'''-]*\b)/g);
  return parts.map(part => {
    const normalized = normalizeWord(part);
    if (!state.glossary.has(normalized)) {
      return document.createTextNode(part);
    }

    const btn = document.createElement('button');
    btn.className = 'glossary-word';
    btn.type = 'button';
    btn.textContent = part;
    btn.addEventListener('click', () => openWordSheet(normalized, section));
    return btn;
  });
}


// ======================== PROGRESS TRACKING ========================

function startProgressTracking() {
  if (state.progressObserver) {
    state.progressObserver.disconnect();
  }

  state.progressObserver = new IntersectionObserver(
    (entries) => {
      let maxIndex = -1;
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const idx = parseInt(entry.target.dataset.index, 10);
          if (idx > maxIndex) maxIndex = idx;
        }
      });

      if (maxIndex >= 0) {
        updateProgress(maxIndex);
      }
    },
    { root: null, threshold: 0.5 }
  );

  dom.reader.querySelectorAll('.paragraph').forEach(el => {
    state.progressObserver.observe(el);
  });
}

function updateProgress(sectionIndex) {
  const total = state.article.sections.length;
  const pct = Math.round(((sectionIndex + 1) / total) * 100);

  dom.progressText.textContent = `${pct}%`;
  dom.progressBar.style.width = `${pct}%`;

  clearTimeout(state._progressTimer);
  state._progressTimer = setTimeout(() => {
    Store.saveProgress(state.currentArticleId, {
      lastSectionId: state.article.sections[sectionIndex].id,
      lastSectionIndex: sectionIndex,
      totalSections: total
    });
  }, 500);
}

function restoreProgress() {
  const progress = Store.getProgress(state.currentArticleId);
  if (!progress) {
    dom.progressText.textContent = '0%';
    dom.progressBar.style.width = '0%';
    return;
  }

  const pct = Math.round(((progress.lastSectionIndex + 1) / progress.totalSections) * 100);
  dom.progressText.textContent = `${pct}%`;
  dom.progressBar.style.width = `${pct}%`;

  requestAnimationFrame(() => {
    const target = document.getElementById(progress.lastSectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}


// ======================== WORD SHEET ========================

function openWordSheet(word, section) {
  const entry = state.glossary.get(word);
  if (!entry) return;

  state.activeWord = word;
  state.activeSection = section;

  dom.wordTitle.textContent = entry.word;
  dom.wordDefinition.textContent = entry.definition;

  const contextText = section.english;
  const regex = new RegExp(`\\b(${escapeRegex(entry.word)})\\b`, 'gi');
  dom.wordContext.innerHTML = escapeHtml(contextText).replace(
    regex,
    '<span class="highlight-word">$1</span>'
  );

  updateFavoriteButton();
  dom.wordBackdrop.hidden = false;
  dom.wordSheet.hidden = false;
}

function closeWordSheet() {
  dom.wordBackdrop.hidden = true;
  dom.wordSheet.hidden = true;
}


// ======================== FAVORITES ========================

function toggleFavorite() {
  if (!state.activeWord) return;

  if (state.favorites[state.activeWord]) {
    delete state.favorites[state.activeWord];
    showToast('已取消收藏');
  } else {
    const entry = state.glossary.get(state.activeWord);
    state.favorites[state.activeWord] = {
      word: entry.word,
      definition: entry.definition,
      articleId: state.currentArticleId,
      articleTitle: state.article.title,
      sectionId: state.activeSection ? state.activeSection.id : null,
      context: state.activeSection ? state.activeSection.english : '',
      savedAt: new Date().toISOString()
    };
    showToast('已收藏到生词本');
  }

  Store.saveFavorites(state.favorites);
  updateFavoriteButton();
}

function updateFavoriteButton() {
  const saved = Boolean(state.favorites[state.activeWord]);
  const btnSpan = dom.favoriteWord.querySelector('span');
  btnSpan.textContent = saved ? '已收藏，点击取消' : '收藏到生词本';
  dom.favoriteWord.classList.toggle('is-saved', saved);
}


// ======================== VOCABULARY PAGE ========================

function renderVocabulary() {
  const query = (dom.vocabSearch.value || '').trim().toLowerCase();
  let words = Object.values(state.favorites).sort(
    (a, b) => (b.savedAt || '').localeCompare(a.savedAt || '')
  );

  if (query) {
    words = words.filter(w =>
      w.word.toLowerCase().includes(query) ||
      w.definition.toLowerCase().includes(query)
    );
  }

  const totalFav = Object.keys(state.favorites).length;
  const articleCount = new Set(Object.values(state.favorites).map(f => f.articleId)).size;
  dom.vocabStats.innerHTML = `
    <div class="stat-item">
      <div class="stat-number">${totalFav}</div>
      <div class="stat-label">收藏单词</div>
    </div>
    <div class="stat-item">
      <div class="stat-number">${articleCount}</div>
      <div class="stat-label">来源文章</div>
    </div>
  `;

  dom.vocabFullList.replaceChildren();

  if (words.length === 0) {
    const emptyMsg = totalFav === 0
      ? '还没有收藏的词。阅读时点击红色单词，再点收藏即可加入这里。'
      : '没有匹配的单词';
    dom.vocabFullList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${totalFav === 0 ? '📝' : '🔍'}</div>
        <div class="empty-title">${totalFav === 0 ? '生词本为空' : '未找到结果'}</div>
        <div class="empty-desc">${emptyMsg}</div>
      </div>
    `;
    return;
  }

  words.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = 'vocab-card';
    card.style.animationDelay = `${Math.min(i * 40, 400)}ms`;

    card.innerHTML = `
      <div class="vocab-card-header">
        <span class="vocab-word">${escapeHtml(item.word)}</span>
        <div class="vocab-actions">
          ${item.articleId ? `
            <button class="vocab-action-btn goto-btn" title="跳转原文">
              <svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            </button>
          ` : ''}
          <button class="vocab-action-btn delete-btn" title="取消收藏">
            <svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
          </button>
        </div>
      </div>
      <div class="vocab-definition">${escapeHtml(item.definition)}</div>
      <div class="vocab-source">
        <span class="vocab-source-tag">${escapeHtml(item.articleTitle || '未知文章')}</span>
        <span>${formatDate(item.savedAt)}</span>
      </div>
    `;

    const gotoBtn = card.querySelector('.goto-btn');
    if (gotoBtn) {
      gotoBtn.addEventListener('click', () => {
        const article = Store.getArticle(item.articleId);
        if (!article) {
          showToast('源文章已被删除');
          return;
        }
        navigateTo('reader', { articleId: item.articleId });
        requestAnimationFrame(() => {
          setTimeout(() => {
            const section = document.getElementById(item.sectionId);
            if (section) {
              section.scrollIntoView({ behavior: 'smooth', block: 'center' });
              section.classList.add('highlight-section');
              setTimeout(() => section.classList.remove('highlight-section'), 2500);
            }
          }, 300);
        });
      });
    }

    const deleteBtn = card.querySelector('.delete-btn');
    deleteBtn.addEventListener('click', () => {
      const wordKey = normalizeWord(item.word);
      delete state.favorites[wordKey];
      Store.saveFavorites(state.favorites);
      showToast(`已取消收藏「${item.word}」`);
      renderVocabulary();
    });

    dom.vocabFullList.append(card);
  });
}


// ======================== CONFIRM DIALOG ========================

let confirmCallback = null;

function showConfirm(title, desc, onConfirm) {
  dom.confirmTitle.textContent = title;
  dom.confirmDesc.textContent = desc;
  confirmCallback = onConfirm;
  dom.confirmBackdrop.hidden = false;
}

function closeConfirm() {
  dom.confirmBackdrop.hidden = true;
  confirmCallback = null;
}

dom.confirmOk.addEventListener('click', () => {
  if (confirmCallback) confirmCallback();
  closeConfirm();
});

dom.confirmBackdrop.addEventListener('click', (e) => {
  if (e.target === dom.confirmBackdrop) closeConfirm();
});


// ======================== TOAST ========================

let toastTimer = null;

function showToast(message) {
  dom.toast.textContent = message;
  dom.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.classList.remove('show');
  }, 2500);
}


// ======================== UTILITIES ========================

function normalizeWord(value) {
  return value.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatDate(isoString) {
  if (!isoString) return '未知时间';
  try {
    const d = new Date(isoString);
    const now = new Date();
    const diff = now - d;
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (mins < 1) return '刚刚';
    if (mins < 60) return `${mins} 分钟前`;
    if (hours < 24) return `${hours} 小时前`;
    if (days < 7) return `${days} 天前`;
    if (days < 365) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  } catch {
    return '未知时间';
  }
}


// ======================== START ========================

init();
