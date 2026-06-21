/* ========================================================================
   英语精读阅读器 — Main Application
   Import: JSON / DOCX (body+translations) / PDF (glossary only)
   Reader: renders section_header, subtitle, body, analysis sections
   ======================================================================== */

// ======================== DATA STORE ========================

const Store = {
  // Sync memory cache
  _articles: {},
  _progress: {},
  _favorites: {},

  async init() {
    if (typeof localforage === 'undefined') {
      console.warn('localforage not loaded, falling back to localStorage');
      this._articles = JSON.parse(localStorage.getItem('reader:articles') || '{}');
      this._progress = JSON.parse(localStorage.getItem('reader:progress') || '{}');
      this._favorites = JSON.parse(localStorage.getItem('reader:favorites') || '{}');
      return;
    }
    this._articles = await localforage.getItem('reader:articles') || {};
    this._progress = await localforage.getItem('reader:progress') || {};
    this._favorites = await localforage.getItem('reader:favorites') || {};
  },

  async _persist(key, data) {
    if (typeof localforage !== 'undefined') {
      await localforage.setItem(`reader:${key}`, data);
    } else {
      localStorage.setItem(`reader:${key}`, JSON.stringify(data));
    }
  },

  getArticles() { return this._articles; },
  getArticle(id) { return this._articles[id] || null; },
  saveArticle(article) {
    this._articles[article.id] = article;
    this._persist('articles', this._articles);
  },
  deleteArticle(id) {
    delete this._articles[id];
    this._persist('articles', this._articles);
    delete this._progress[id];
    this._persist('progress', this._progress);
  },

  getAllProgress() { return this._progress; },
  getProgress(articleId) { return this._progress[articleId] || null; },
  saveProgress(articleId, data) {
    this._progress[articleId] = { ...data, updatedAt: new Date().toISOString() };
    this._persist('progress', this._progress);
  },

  getFavorites() { return this._favorites; },
  saveFavorites(favorites) {
    this._favorites = favorites;
    this._persist('favorites', this._favorites);
  },
  getFavoriteCount(articleId) {
    return Object.values(this._favorites).filter(f => f.articleId === articleId).length;
  }
};


// ======================== APP STATE ========================

const state = {
  currentView: 'bookshelf',
  currentArticleId: null,
  article: null,
  glossary: new Map(),
  favorites: {}, // Will be initialized after Store.init()
  activeWord: null,
  activeSection: null,
  progressObserver: null,
  _progressTimer: null,
  _scrollHideHandler: null,
};


// ======================== DOM REFS ========================

const $ = (sel) => document.querySelector(sel);

const dom = {
  bookshelfView: $('#bookshelfView'),
  readerView: $('#readerView'),
  vocabView: $('#vocabView'),
  bookshelf: $('#bookshelf'),
  importBtn: $('#importBtn'),
  fileInputJson: $('#fileInputJson'),
  fileInputDocx: $('#fileInputDocx'),
  fileInputPdf: $('#fileInputPdf'),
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
  importBackdrop: $('#importBackdrop'),
  importModal: $('#importModal'),
  importModalClose: $('#importModalClose'),
  importJsonOption: $('#importJsonOption'),
  importDocxOption: $('#importDocxOption'),
  importPdfOption: $('#importPdfOption'),
  parseBackdrop: $('#parseBackdrop'),
  parseTitle: $('#parseTitle'),
  parseDesc: $('#parseDesc'),
  confirmBackdrop: $('#confirmBackdrop'),
  confirmTitle: $('#confirmTitle'),
  confirmDesc: $('#confirmDesc'),
  confirmCancel: $('#confirmCancel'),
  confirmOk: $('#confirmOk'),
  toast: $('#toast'),
};


// ======================== INIT ========================

async function init() {
  if (typeof pdfjsLib !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }
  
  await Store.init();
  state.favorites = Store.getFavorites();
  
  // Set default server IP if not set
  if (!localStorage.getItem('server_ip')) {
    localStorage.setItem('server_ip', 'http://192.168.1.100:8000');
  }
  
  await ensureSampleData();
  navigateTo('bookshelf');
  bindGlobalEvents();
}

async function ensureSampleData() {
  const articles = Store.getArticles();
  if (Object.keys(articles).length > 0) return;

  const dataFiles = [
    '../data/12.29 探访义乌："雪球式"全球化.json',
    '../data/12.30 动物学：爪爪与效应.json',
    '../data/12.31 梧桐专栏：新贵崛起.json',
    '../data/sample-article.json',
  ];

  let loaded = 0;
  for (const url of dataFiles) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.sections && Array.isArray(data.sections)) {
          if (!data.id) data.id = 'import_' + Date.now() + '_' + loaded;
          if (!data.importedAt) data.importedAt = new Date().toISOString();
          if (!data.glossary) data.glossary = [];
          data.sections = data.sections.map(s => ({ type: 'body', ...s }));
          Store.saveArticle(data);
          loaded++;
        }
      }
    } catch { /* skip */ }
  }

  if (loaded === 0) {
    Store.saveArticle(createFallbackSample());
  }
}

function createFallbackSample() {
  return {
    id: 'sample_fallback',
    title: 'Welcome to Deep Reader',
    importedAt: new Date().toISOString(),
    sections: [
      { id: 'p1', type: 'body', english: 'Reading on a phone should feel focused, fluid, and easy to continue after a short break.', translation: '在手机上阅读应该专注、流畅，并且在短暂休息后也容易继续。' },
      { id: 'p2', type: 'body', english: 'When a glossary word appears in the passage, the app highlights it and keeps the explanation one tap away.', translation: '当词表单词出现在文章中时，应用会标出它，并让解释可以一键查看。' },
      { id: 'p3', type: 'body', english: 'The translation remains hidden by default, so learners can test their understanding before opening it.', translation: '翻译默认隐藏，因此学习者可以先检验自己的理解，再打开译文。' }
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

  dom.importBtn.addEventListener('click', () => openImportModal());
  dom.importModalClose.addEventListener('click', closeImportModal);
  dom.importBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.importBackdrop) closeImportModal();
  });

  // Settings
  const settingsBtn = $('#settingsBtn');
  const settingsBackdrop = $('#settingsBackdrop');
  const settingsModalClose = $('#settingsModalClose');
  const serverIpInput = $('#serverIpInput');
  const syncFromServerBtn = $('#syncFromServerBtn');

  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      serverIpInput.value = localStorage.getItem('server_ip') || '';
      settingsBackdrop.hidden = false;
      requestAnimationFrame(() => $('#settingsModal').classList.add('is-open'));
    });
  }

  if (settingsModalClose) {
    settingsModalClose.addEventListener('click', () => {
      localStorage.setItem('server_ip', serverIpInput.value.trim());
      $('#settingsModal').classList.remove('is-open');
      setTimeout(() => { settingsBackdrop.hidden = true; }, 300);
    });
  }

  if (syncFromServerBtn) {
    syncFromServerBtn.addEventListener('click', async () => {
      localStorage.setItem('server_ip', serverIpInput.value.trim());
      await syncFromServer();
    });
  }

  // JSON import
  dom.importJsonOption.addEventListener('click', () => {
    closeImportModal();
    dom.fileInputJson.value = '';
    dom.fileInputJson.click();
  });

  // PDF import (Full Article + Glossary)
  dom.importPdfOption.addEventListener('click', () => {
    closeImportModal();
    dom.fileInputPdf.value = '';
    dom.fileInputPdf.click();
  });

  // DOCX import
  dom.importDocxOption.addEventListener('click', () => {
    closeImportModal();
    dom.fileInputDocx.value = '';
    dom.fileInputDocx.click();
  });

  dom.fileInputJson.addEventListener('change', handleJsonImport);
  dom.fileInputPdf.addEventListener('change', handlePdfImport);
  dom.fileInputDocx.addEventListener('change', handleDocxImport);

  dom.backButton.addEventListener('click', () => navigateTo('bookshelf'));
  dom.closeWord.addEventListener('click', closeWordSheet);
  dom.wordBackdrop.addEventListener('click', closeWordSheet);
  dom.favoriteWord.addEventListener('click', toggleFavorite);
  dom.confirmCancel.addEventListener('click', closeConfirm);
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

function showParseProgress(title, desc) {
  dom.parseTitle.textContent = title;
  dom.parseDesc.textContent = desc;
  dom.parseBackdrop.hidden = false;
}

function hideParseProgress() {
  dom.parseBackdrop.hidden = true;
}


// ======================== SERVER SYNC ========================

async function syncFromServer() {
  const ip = localStorage.getItem('server_ip');
  if (!ip) {
    showToast('❌ 请先填写电脑端 IP 地址');
    return;
  }
  
  const baseUrl = ip.startsWith('http') ? ip : `http://${ip}`;
  showParseProgress('正在连接电脑...', '正在拉取文章列表');
  
  try {
    const res = await fetch(`${baseUrl}/api/articles`);
    if (!res.ok) throw new Error('网络请求失败');
    const articles = await res.json();
    
    let downloaded = 0;
    for (let i = 0; i < articles.length; i++) {
      const artMeta = articles[i];
      dom.parseDesc.textContent = `正在下载: ${artMeta.title || '文章'} (${i+1}/${articles.length})`;
      
      const artRes = await fetch(`${baseUrl}/api/articles/${artMeta.id}`);
      if (!artRes.ok) continue;
      
      const artData = await artRes.json();
      
      // format transformation for local structure
      const localArticle = {
        id: artData.id,
        title: artData.title,
        importedAt: artData.imported_at,
        source: { pdf: artData.source_pdf },
        sections: artData.sections.map(s => ({
          id: s.id,
          type: 'body', // default for now
          english: s.english_text,
          translation: s.translation_text
        })),
        glossary: artData.glossary.map(g => ({
          word: g.word,
          definition: g.content,
          phonetic: g.phonetic,
          pos: g.pos
        }))
      };
      
      Store.saveArticle(localArticle);
      downloaded++;
    }
    
    // Upload favorites to Server
    dom.parseDesc.textContent = `正在同步生词本...`;
    const favList = Object.values(Store.getFavorites()).map(f => ({
      word: f.word,
      definition: f.definition,
      article_id: f.articleId,
      section_id: f.sectionId,
      context_text: f.contextText,
      saved_at: f.savedAt || new Date().toISOString()
    }));
    
    if (favList.length > 0) {
      await fetch(`${baseUrl}/api/favorites/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(favList)
      }).catch(e => console.warn('Failed to upload favorites', e));
    }
    
    hideParseProgress();
    showToast(`✅ 成功从电脑同步了 ${downloaded} 篇文章！`);
    $('#settingsModal').classList.remove('is-open');
    setTimeout(() => { $('#settingsBackdrop').hidden = true; }, 300);
    renderBookshelf();
  } catch (err) {
    hideParseProgress();
    console.error(err);
    showToast(`❌ 同步失败: 无法连接到电脑，请检查 IP 和网络`);
  }
}

// ======================== JSON IMPORT ========================

async function handleJsonImport(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  let imported = 0;

  for (const file of files) {
    try {
      let data = JSON.parse(await file.text());

      if (Array.isArray(data)) {
        data = { sections: data, glossary: [] };
      }

      if (!data.sections || !Array.isArray(data.sections)) {
        showToast(`「${file.name}」格式不正确`);
        continue;
      }
      if (!data.id) data.id = 'import_' + Date.now() + '_' + Math.random().toString(36).slice(2,8);
      if (!data.importedAt) data.importedAt = new Date().toISOString();
      if (!data.glossary) data.glossary = [];
      data.sections = data.sections.map(s => ({ type: 'body', ...s }));
      Store.saveArticle(data);
      imported++;
    } catch {
      showToast(`「${file.name}」解析失败`);
    }
  }
  e.target.value = '';
  if (imported > 0) { showToast(`✅ 成功导入 ${imported} 篇文章`); renderBookshelf(); }
}


// ======================== DOCX IMPORT ========================

async function handleDocxImport(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  showParseProgress('正在解析 DOCX…', file.name);
  try {
    const { sections, title } = await parseDocx(file);
    const article = {
      id: 'article_' + simpleHash(file.name + file.size),
      title,
      importedAt: new Date().toISOString(),
      source: { docx: file.name, pdf: null },
      sections,
      glossary: [],
    };
    Store.saveArticle(article);
    hideParseProgress();
    const bodyCount = sections.filter(s => s.type === 'body').length;
    showToast(`✅ 导入成功：${bodyCount} 段正文`);
    renderBookshelf();
  } catch (err) {
    hideParseProgress();
    console.error(err);
    showToast(`❌ DOCX 解析失败：${err.message || '请检查文件'}`);
  }
}

async function parseDocx(file) {
  if (typeof JSZip === 'undefined') throw new Error('JSZip 未加载，请检查网络');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) throw new Error('无法读取 DOCX 内容');
  const xml = await xmlFile.async('string');

  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const nsResolver = doc.createNSResolver(doc.documentElement);
  const textNodes = doc.evaluate('//w:p//w:t', doc, nsResolver, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);

  const paragraphs = [];
  let currentPara = '';

  const allParas = doc.evaluate('//w:p', doc, nsResolver, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  for (let i = 0; i < allParas.snapshotLength; i++) {
    const para = allParas.snapshotItem(i);
    const texts = doc.evaluate('.//w:t', para, nsResolver, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    let text = '';
    for (let j = 0; j < texts.snapshotLength; j++) {
      text += texts.snapshotItem(j).textContent || '';
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (text) paragraphs.push(text);
  }

  const sections = [];
  let sectionId = 1;
  let title = file.name.replace(/\.docx?$/i, '');

  for (let i = 0; i < paragraphs.length; i++) {
    const cur = paragraphs[i];
    if (!cur) continue;

    if (looksEnglish(cur)) {
      let translation = '';
      if (i + 1 < paragraphs.length && looksChinese(paragraphs[i + 1])) {
        translation = paragraphs[i + 1];
        i++;
      }

      if (sections.length === 0 && cur.length <= 120) {
        title = cur;
        sections.push({ id: `s${sectionId++}`, type: 'subtitle', english: cur, translation: '' });
      } else {
        sections.push({ id: `p${sectionId++}`, type: 'body', english: cur, translation });
      }
    } else if (looksChinese(cur)) {
      sections.push({ id: `p${sectionId++}`, type: 'body', english: '', translation: cur });
    }
  }

  return { sections, title };
}


// ======================== PDF FULL PARSER ========================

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
]);

async function handlePdfImport(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  showParseProgress('正在解析 PDF…', file.name);
  try {
    const { sections, glossary } = await parsePdfFull(file);
    const title = pickTitle(file.name, sections);
    const article = {
      id: 'article_' + simpleHash(file.name + file.size),
      title,
      importedAt: new Date().toISOString(),
      source: { docx: null, pdf: file.name },
      sections,
      glossary,
    };
    Store.saveArticle(article);
    hideParseProgress();
    const bodyCount = sections.filter(s => s.type === 'body').length;
    showToast(`✅ 导入成功：${bodyCount} 段正文，${glossary.length} 个词汇`);
    renderBookshelf();
  } catch (err) {
    hideParseProgress();
    console.error(err);
    showToast(`❌ PDF 解析失败：${err.message || '请检查文件'}`);
  }
}

async function parsePdfFull(file) {
  if (typeof pdfjsLib === 'undefined') throw new Error('PDF.js 未加载，请检查网络');
  const pdfDoc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  
  const articleLines = [];
  const glossaryLines = [];

  const processMap = (map, outList, pageNum) => {
    const sortedYs = [...map.keys()].sort((a, b) => b - a);
    for (const y of sortedYs) {
      const lineStr = normalizeSpace(map.get(y).sort((a, b) => a.x - b.x).map(i => i.str).join(' '));
      if (lineStr) outList.push({ page: pageNum, y, text: lineStr });
    }
  };

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    const midX = viewport.width / 2;
    const content = await page.getTextContent();

    const leftMap = new Map();
    const rightMap = new Map();

    const totalTextLen = content.items.reduce((s, it) => s + (it.str || '').length, 0);
    const isImagePage = content.items.length < 5 || (content.items.length < 30 && totalTextLen < 100);

    if (isImagePage) {
      showParseProgress('正在 OCR 识别第 ' + pageNum + ' 页…', '首次使用需下载语言包，请稍候');
      try {
        if (typeof Tesseract === 'undefined') throw new Error('Tesseract.js 未加载');
        const ocrScale = 2.0;
        const ocrViewport = page.getViewport({ scale: ocrScale });
        const canvas = document.createElement('canvas');
        canvas.width = ocrViewport.width;
        canvas.height = ocrViewport.height;
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport: ocrViewport }).promise;

        const worker = await Tesseract.createWorker('eng+chi_sim');
        const { data } = await worker.recognize(canvas);
        await worker.terminate();

        const fullText = normalizeMarkers(data.text.replace(/\n+/g, ' ')).trim();
        console.log('[OCR page ' + pageNum + '] text:', fullText.substring(0, 300));

        if (fullText.length > 10) {
          const paraParts = fullText.split(/(?=【\d+】)/).filter(p => p.trim());
          const pageHeight = ocrViewport.height;
          if (paraParts.length > 0 && /【\d+】/.test(paraParts[0])) {
            paraParts.forEach((para, idx) => {
              const y = Math.round(pageHeight - (idx / paraParts.length) * pageHeight);
              leftMap.set(y, [{ x: 0, str: normalizeSpace(para) }]);
            });
          } else {
            leftMap.set(Math.round(pageHeight / 2), [{ x: 0, str: fullText }]);
          }
          console.log('[OCR page ' + pageNum + '] added to article lines');
        } else {
          console.log('[OCR page ' + pageNum + '] text too short, skipping');
        }
      } catch (e) {
        console.error('[OCR page ' + pageNum + '] FAILED:', e.message);
        showToast('OCR 识别失败: ' + e.message);
      }
    } else {
    
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      
      // Remove superscript numbers from English words (e.g. "ailing1" -> "ailing")
      let cleanStr = item.str.replace(/\b([A-Za-z]+)\d+\b/g, '$1');
      
      const x = item.transform[4];
      const y = Math.round(item.transform[5]);
      
      const targetMap = x < midX ? leftMap : rightMap;
      
      // Find a Y coordinate within 4 pixels to merge same line
      let matchedY = y;
      for (const existingY of targetMap.keys()) {
        if (Math.abs(existingY - y) <= 4) {
          matchedY = existingY;
          break;
        }
      }
      
      if (!targetMap.has(matchedY)) targetMap.set(matchedY, []);
      targetMap.get(matchedY).push({ x, str: cleanStr });
    }
    }

    processMap(leftMap, articleLines, pageNum);
    processMap(rightMap, glossaryLines, pageNum);
  }

  // 1. Reconstruct paragraphs from article lines
  const paragraphs = reconstructArticleParagraphs(articleLines);
  console.log('[PDF] Total article lines:', articleLines.length);
  console.log('[PDF] Reconstructed paragraphs:', paragraphs.length);
  paragraphs.forEach((p, i) => console.log('  para[' + i + ']:', p.substring(0, 70)));
  
  // 2. Build sections (pair English with Chinese translation immediately following)
  const sections = buildSectionsFromPdf(paragraphs);
  console.log('[PDF] Built sections:', sections.length);
  sections.forEach((s, i) => console.log('  section[' + i + '] ' + s.type + ':', (s.english || '').substring(0, 50)));
  
  // 3. Extract glossary from right column
  const glossary = extractGlossary(glossaryLines);

  return { sections, glossary };
}

function splitLineAtMarkers(text) {
  const parts = text.split(/(?=【\s*\d+\s*】)/);
  return parts.filter(p => p.trim());
}

function normalizeMarkers(text) {
  return text
    .replace(/[\[\(（]\s*(\d+)\s*[\]\)）]/g, '【$1】')
    .replace(/[【\[]\s*(\d+|[OIl1]{1,3})\s*[】\]]/g, function(match, num) {
      const normalized = num.replace(/O/g, '0').replace(/I/g, '1').replace(/l/g, '1');
      return '【' + normalized + '】';
    })
    .replace(/【\s*(\d+)\s*】/g, '【$1】');
}

function reconstructArticleParagraphs(lines) {
  const paragraphs = [];
  let currentPara = '';
  let lastY = -1;
  const analysisRe = /^\d+\.\s/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = normalizeMarkers(line.text);

    const segments = text.split(/(?=【\d+】)/);

    for (let j = 0; j < segments.length; j++) {
      const seg = segments[j].trim();
      if (!seg) continue;

      if (/^【\d+】/.test(seg)) {
        if (currentPara) paragraphs.push(currentPara.trim());
        currentPara = seg;
      } else if (j > 0) {
        if (currentPara) paragraphs.push(currentPara.trim());
        currentPara = seg;
      } else if (analysisRe.test(seg)) {
        if (currentPara) paragraphs.push(currentPara.trim());
        currentPara = seg;
      } else {
        currentPara = currentPara ? currentPara + ' ' + seg : seg;
      }
    }
    lastY = line.y;
  }
  if (currentPara) paragraphs.push(currentPara.trim());
  return paragraphs;
}

function findCjkAsciiBoundary(text) {
  const markerMatch = text.match(/【\s*\d+\s*】/);
  if (markerMatch) {
    const markerPos = text.indexOf(markerMatch[0]);
    if (markerPos > 0) {
      const before = text.substring(0, markerPos).trim();
      const after = text.substring(markerPos).trim();
      if (before && after && looksEnglish(after.substring(0, 20))) return [before, after];
    }
  }

  let lastCJK = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(text[i])) {
      lastCJK = i;
    } else if ((ch >= 0x41 && ch <= 0x5A || ch >= 0x61 && ch <= 0x7A) && lastCJK >= 0) {
      if (lastCJK > 10) {
        let splitAt = lastCJK + 1;
        while (splitAt < i && text[splitAt] === ' ') splitAt++;
        const before = text.substring(0, splitAt).trim();
        const after = text.substring(splitAt).trim();
        if (before && after && looksEnglish(after) && after.length > 20) return [before, after];
      }
      break;
    }
  }
  return null;
}

function splitMixedParagraph(text) {
  let lastAsciiLetter = -1;
  let foundSplit = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    const isAsciiLetter = (ch >= 0x41 && ch <= 0x5A) || (ch >= 0x61 && ch <= 0x7A);
    const isCJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(text[i]);

    if (isAsciiLetter && !foundSplit) {
      lastAsciiLetter = i;
    } else if (isCJK && lastAsciiLetter >= 0 && !foundSplit) {
      const before = text.substring(0, lastAsciiLetter + 1).trim();
      const after = text.substring(i).trim();
      if (before && after && looksEnglish(before) && looksChinese(after)) {
        return [before, after];
      }
    }
  }

  let lastCJK = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(text[i])) {
      lastCJK = i;
    } else if ((ch >= 0x41 && ch <= 0x5A || ch >= 0x61 && ch <= 0x7A) && lastCJK >= 0) {
      let splitAt = lastCJK + 1;
      while (splitAt < i && text[splitAt] === ' ') splitAt++;
      const before = text.substring(0, splitAt).trim();
      const after = text.substring(splitAt).trim();
      if (after && looksEnglish(after)) return [before, after];
      break;
    }
  }
  return null;
}

function buildSectionsFromPdf(paragraphs) {
  const sections = [];
  let id = 1;
  const markerRe = /【\d+】/;
  const analysisRe = /^\d+\.\s/;

  let i = 0;
  while (i < paragraphs.length) {
    const raw = paragraphs[i];
    if (!raw.trim()) { i++; continue; }

    const trimmed = raw.trim();

    if (analysisRe.test(trimmed)) { i++; continue; }

    const markerMatch = trimmed.match(/^(【\d+】)/);
    if (!markerMatch) { i++; continue; }

    const marker = markerMatch[1];
    const content = trimmed.substring(marker.length).trim();
    if (!content) { i++; continue; }

    const mixed = splitMixedParagraph(content);
    if (mixed) {
      const [enPart, zhPart] = mixed;
      if (looksEnglish(enPart)) {
        sections.push({ id: `p${id++}`, type: 'body', english: marker + ' ' + enPart, translation: zhPart });
        i++;
        continue;
      }
    }

    if (looksEnglish(content)) {
      let translation = '';
      if (i + 1 < paragraphs.length) {
        const nextRaw = paragraphs[i + 1].trim();
        if (!analysisRe.test(nextRaw) && !markerRe.test(nextRaw) && looksChinese(nextRaw)) {
          translation = nextRaw;
          i += 2;
        } else {
          i++;
        }
      } else {
        i++;
      }
      sections.push({ id: `p${id++}`, type: 'body', english: trimmed, translation: translation });
      continue;
    }

    i++;
  }
  return sections;
}

function extractGlossary(lines) {
  const glossary = [], seen = new Set();
  const pattern = /^([A-Za-z][A-Za-z''\-]{1,30})(?:\s+(?:\/[^/]+\/|\[[^\]]+\]))?\s+(.{2,})$/;
  const posPattern = /^(?:n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|phrasal|名词|动词|形容词|副词)/;

  for (const { page, text } of lines) {
    const m = pattern.exec(text);
    if (!m) continue;
    const word = m[1].replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase();
    const def = m[2].trim();
    if (!word || word.length < 3 || STOPWORDS.has(word) || seen.has(word)) continue;
    if (!/[\u4e00-\u9fff]/.test(def) || def.length > 200) continue;
    if (!posPattern.test(def) && cjkRatio(def) < 0.15) continue;
    seen.add(word);
    glossary.push({ word, definition: def, sourcePage: page });
  }
  return glossary;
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
        <div class="empty-desc">点击右下角 <strong>+</strong> 按钮<br>导入 DOCX、PDF 或 JSON 文件</div>
      </div>`;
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
    const bodySections = (article.sections || []).filter(s => !s.type || s.type === 'body' || s.type === 'subtitle');
    const total = bodySections.length;
    const read = progress ? Math.min(progress.lastSectionIndex + 1, total) : 0;
    const pct = total > 0 ? Math.round((read / total) * 100) : 0;
    const favCount = Store.getFavoriteCount(article.id);
    const glossaryCount = (article.glossary || []).length;

    const card = document.createElement('div');
    card.className = 'article-card';
    card.innerHTML = `
      <div class="card-title">${escapeHtml(article.title || '未命名文章')}</div>
      <div class="card-meta">
        <span class="card-meta-item">📅 ${formatDate(article.importedAt)}</span>
        ${glossaryCount > 0 ? `<span class="card-meta-item">📝 ${glossaryCount} 词</span>` : ''}
        ${favCount > 0 ? `<span class="card-meta-item">⭐ ${favCount}</span>` : ''}
      </div>
      <div class="card-progress">
        <div class="card-progress-bar">
          <div class="card-progress-fill" style="width:${pct}%"></div>
        </div>
        <div class="card-progress-pct">${pct > 0 ? pct + '%' : ''}</div>
      </div>
      <button class="card-delete-btn" title="删除">✕</button>`;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-delete-btn')) return;
      navigateTo('reader', { articleId: article.id });
    });

    card.querySelector('.card-delete-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      showConfirm('确认删除', `删除「${article.title}」后无法恢复，确定吗？`, () => {
        Store.deleteArticle(article.id);
        showToast('已删除');
        renderBookshelf();
      });
    });

    grid.append(card);
  });
  dom.bookshelf.append(grid);
}


// ======================== READER ========================

function openArticle(articleId) {
  const article = Store.getArticle(articleId);
  if (!article) { showToast('文章未找到'); navigateTo('bookshelf'); return; }

  state.currentArticleId = articleId;
  state.article = article;
  state.glossary = new Map(
    (article.glossary || []).map(e => [normalizeWord(e.word), {
      word: e.word,
      phonetic: e.phonetic || '',
      pos: e.pos || '',
      content: e.content || e.definition || '',
    }])
  );

  renderReader();
  restoreProgress();
  startProgressTracking();
}

function renderReader() {
  dom.articleTitle.textContent = state.article.title || '未命名文章';
  dom.reader.replaceChildren();

  // Track global section index for progress (only count body+subtitle)
  let bodyIndex = 0;

  (state.article.sections || []).forEach((section) => {
    const type = section.type || 'body';

    // ── Section divider header (e.g. 长难句精讲) ──
    if (type === 'section_header') {
      const divider = document.createElement('div');
      divider.className = 'section-divider';
      divider.id = section.id;
      divider.innerHTML = `
        <div class="section-divider-line"></div>
        <div class="section-divider-title">${escapeHtml(section.english)}</div>
        <div class="section-divider-line"></div>`;
      dom.reader.append(divider);
      return;
    }

    // ── Subtitle ──
    if (type === 'subtitle') {
      const el = document.createElement('div');
      el.className = 'article-subtitle';
      el.id = section.id;
      el.dataset.index = bodyIndex++;
      el.textContent = section.english;
      dom.reader.append(el);
      return;
    }

    // ── Body paragraph ──
    if (type === 'body') {
      const el = document.createElement('section');
      el.className = 'paragraph';
      el.id = section.id;
      el.dataset.index = bodyIndex++;

      const p = document.createElement('p');
      p.className = 'paragraph-text';
      p.append(...renderWords(section.english, section));

      el.append(p);

      if (section.translation) {
        const toggleBtn = document.createElement('button');
        toggleBtn.className = 'translation-toggle';
        toggleBtn.type = 'button';
        toggleBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg><span>展开翻译</span>`;

        const translEl = document.createElement('div');
        translEl.className = 'translation';
        translEl.textContent = section.translation;
        translEl.hidden = true;

        toggleBtn.addEventListener('click', () => {
          const open = !translEl.hidden;
          translEl.hidden = open;
          toggleBtn.querySelector('span').textContent = open ? '展开翻译' : '收起翻译';
          toggleBtn.classList.toggle('is-open', !open);
        });

        el.append(toggleBtn, translEl);
      }

      dom.reader.append(el);
      return;
    }

    // ── Analysis / 长难句 entry ──
    if (type === 'analysis') {
      const el = document.createElement('div');
      el.className = 'analysis-card';
      el.id = section.id;

      const sentenceHtml = section.english
        ? `<div class="analysis-sentence">${escapeHtml(section.english)}</div>` : '';

      const analysisHtml = section.translation
        ? `<div class="analysis-body">${escapeHtml(section.translation).replace(/\n/g, '<br>')}</div>` : '';

      el.innerHTML = sentenceHtml + analysisHtml;
      dom.reader.append(el);
      return;
    }
  });

  setupReaderScrollHide();
}

function renderWords(text, section) {
  const parts = text.split(/(\b[A-Za-z][A-Za-z'''-]*\b)/g);
  return parts.map(part => {
    const norm = normalizeWord(part);
    if (!state.glossary.has(norm)) return document.createTextNode(part);
    const btn = document.createElement('button');
    btn.className = 'glossary-word';
    btn.type = 'button';
    btn.textContent = part;
    btn.addEventListener('click', () => openWordSheet(norm, section));
    return btn;
  });
}


// ======================== READER SCROLL HIDE TOPBAR ========================

function setupReaderScrollHide() {
  const topbar = dom.readerView.querySelector('.reader-topbar');
  const progressBarWrap = dom.readerView.querySelector('.progress-bar-wrap');
  if (!topbar) return;

  // Reset state
  topbar.classList.remove('topbar-hidden');
  if (progressBarWrap) progressBarWrap.classList.remove('topbar-hidden');

  // Remove old listener if any
  if (state._scrollHideHandler) dom.reader.removeEventListener('scroll', state._scrollHideHandler);

  let lastScrollY = 0;
  let ticking = false;

  state._scrollHideHandler = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const scrollY = dom.reader.scrollTop;
      const delta = scrollY - lastScrollY;

      if (delta > 8 && scrollY > 120) {
        topbar.classList.add('topbar-hidden');
        if (progressBarWrap) progressBarWrap.classList.add('topbar-hidden');
      } else if (delta < -4) {
        topbar.classList.remove('topbar-hidden');
        if (progressBarWrap) progressBarWrap.classList.remove('topbar-hidden');
      }

      lastScrollY = scrollY;
      ticking = false;
    });
  };

  dom.reader.addEventListener('scroll', state._scrollHideHandler);
}


// ======================== PROGRESS TRACKING ========================

function startProgressTracking() {
  if (state.progressObserver) state.progressObserver.disconnect();
  state.progressObserver = new IntersectionObserver((entries) => {
    let maxIndex = -1;
    entries.forEach(e => {
      if (e.isIntersecting) {
        const idx = parseInt(e.target.dataset.index, 10);
        if (!isNaN(idx) && idx > maxIndex) maxIndex = idx;
      }
    });
    if (maxIndex >= 0) updateProgress(maxIndex);
  }, { root: dom.reader, threshold: 0.5 });

  // Observe both body paragraphs and subtitles (they carry dataset.index)
  dom.reader.querySelectorAll('.paragraph, .article-subtitle').forEach(el => {
    state.progressObserver.observe(el);
  });
}

function updateProgress(sectionIndex) {
  // Count body sections for progress
  const bodySections = (state.article.sections || []).filter(
    s => !s.type || s.type === 'body' || s.type === 'subtitle'
  );
  const total = bodySections.length;
  const pct = Math.round(((sectionIndex + 1) / total) * 100);
  dom.progressText.textContent = `${pct}%`;
  dom.progressBar.style.width = `${pct}%`;

  clearTimeout(state._progressTimer);
  state._progressTimer = setTimeout(() => {
    const section = bodySections[sectionIndex];
    if (section) {
      Store.saveProgress(state.currentArticleId, {
        lastSectionId: section.id,
        lastSectionIndex: sectionIndex,
        totalSections: total,
      });
    }
  }, 500);
}

function restoreProgress() {
  const progress = Store.getProgress(state.currentArticleId);
  if (!progress) { dom.progressText.textContent = '0%'; dom.progressBar.style.width = '0%'; return; }
  const pct = Math.round(((progress.lastSectionIndex + 1) / progress.totalSections) * 100);
  dom.progressText.textContent = `${pct}%`;
  dom.progressBar.style.width = `${pct}%`;
  requestAnimationFrame(() => {
    const target = document.getElementById(progress.lastSectionId);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}


// ======================== WORD SHEET ========================

function formatWordContent(content, word) {
  if (!content) return '';
  const wordRegex = new RegExp(`\\b(${escapeRegex(word)})\\b`, 'gi');
  let html = escapeHtml(content);
  return html.replace(wordRegex, '<span class="highlight-word">$1</span>');
}

function openWordSheet(word, section) {
  const entry = state.glossary.get(word);
  if (!entry) return;
  state.activeWord = word;
  state.activeSection = section;
  dom.wordTitle.textContent = entry.word;

  const phoneticEl = document.getElementById('wordPhonetic');
  const posEl = document.getElementById('wordPos');
  if (phoneticEl) phoneticEl.textContent = entry.phonetic || '';
  if (posEl) posEl.textContent = entry.pos || '';

  dom.wordDefinition.innerHTML = formatWordContent(entry.content || entry.definition || '', entry.word);

  const regex = new RegExp(`\\b(${escapeRegex(entry.word)})\\b`, 'gi');
  dom.wordContext.innerHTML = escapeHtml(section.english).replace(
    regex, '<span class="highlight-word">$1</span>'
  );

  updateFavoriteButton();
  dom.wordBackdrop.hidden = false;
  dom.wordSheet.hidden = false;
  document.body.classList.add('sheet-open');
}

function closeWordSheet() {
  dom.wordBackdrop.hidden = true;
  dom.wordSheet.hidden = true;
  document.body.classList.remove('sheet-open');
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
      word: entry.word, definition: entry.content || entry.definition,
      phonetic: entry.phonetic || '', pos: entry.pos || '',
      articleId: state.currentArticleId, articleTitle: state.article.title,
      sectionId: state.activeSection?.id || null,
      context: state.activeSection?.english || '',
      savedAt: new Date().toISOString(),
    };
    showToast('已收藏到生词本');
  }
  Store.saveFavorites(state.favorites);
  updateFavoriteButton();
}

function updateFavoriteButton() {
  const saved = Boolean(state.favorites[state.activeWord]);
  dom.favoriteWord.querySelector('span').textContent = saved ? '已收藏，点击取消' : '收藏到生词本';
  dom.favoriteWord.classList.toggle('is-saved', saved);
}


// ======================== VOCABULARY PAGE ========================

function renderVocabulary() {
  const query = (dom.vocabSearch.value || '').trim().toLowerCase();
  let words = Object.values(state.favorites).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  if (query) words = words.filter(w => w.word.toLowerCase().includes(query) || w.definition.toLowerCase().includes(query));

  const total = Object.keys(state.favorites).length;
  const articleCount = new Set(Object.values(state.favorites).map(f => f.articleId)).size;
  dom.vocabStats.innerHTML = `
    <div class="stat-item"><div class="stat-number">${total}</div><div class="stat-label">收藏单词</div></div>
    <div class="stat-item"><div class="stat-number">${articleCount}</div><div class="stat-label">来源文章</div></div>`;

  dom.vocabFullList.replaceChildren();
  if (words.length === 0) {
    dom.vocabFullList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${total === 0 ? '📝' : '🔍'}</div>
        <div class="empty-title">${total === 0 ? '生词本为空' : '未找到结果'}</div>
        <div class="empty-desc">${total === 0 ? '阅读时点击红色单词，再点收藏即可' : '没有匹配的单词'}</div>
      </div>`;
    return;
  }

  words.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = 'vocab-card';
    card.style.animationDelay = `${Math.min(i * 40, 400)}ms`;
    card.innerHTML = `
      <div class="vocab-card-header">
        <div class="vocab-word-group">
          <span class="vocab-word">${escapeHtml(item.word)}</span>
          ${item.phonetic ? `<span class="vocab-phonetic">${escapeHtml(item.phonetic)}</span>` : ''}
          ${item.pos ? `<span class="vocab-pos">${escapeHtml(item.pos)}</span>` : ''}
        </div>
        <div class="vocab-actions">
          ${item.articleId ? `<button class="vocab-action-btn goto-btn" title="跳转原文"><svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></button>` : ''}
          <button class="vocab-action-btn delete-btn" title="取消收藏"><svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg></button>
        </div>
      </div>
      <div class="vocab-definition">${formatWordContent(item.definition || item.content || '', item.word)}</div>
      <div class="vocab-source"><span class="vocab-source-tag">${escapeHtml(item.articleTitle || '未知')}</span><span>${formatDate(item.savedAt)}</span></div>`;

    const gotoBtn = card.querySelector('.goto-btn');
    if (gotoBtn) {
      gotoBtn.addEventListener('click', () => {
        if (!Store.getArticle(item.articleId)) { showToast('源文章已被删除'); return; }
        navigateTo('reader', { articleId: item.articleId });
        requestAnimationFrame(() => {
          setTimeout(() => {
            const sec = document.getElementById(item.sectionId);
            if (sec) {
              sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
              sec.classList.add('highlight-section');
              setTimeout(() => sec.classList.remove('highlight-section'), 2500);

              const wordNorm = normalizeWord(item.word);
              const wordButtons = sec.querySelectorAll('.glossary-word');
              for (const btn of wordButtons) {
                if (normalizeWord(btn.textContent) === wordNorm) {
                  btn.classList.add('highlight-target-word');
                  setTimeout(() => btn.classList.remove('highlight-target-word'), 3000);
                  break;
                }
              }
            }
          }, 300);
        });
      });
    }

    card.querySelector('.delete-btn').addEventListener('click', () => {
      delete state.favorites[normalizeWord(item.word)];
      Store.saveFavorites(state.favorites);
      showToast(`已取消收藏「${item.word}」`);
      renderVocabulary();
    });

    dom.vocabFullList.append(card);
  });
}


// ======================== CONFIRM ========================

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

dom.confirmOk.addEventListener('click', () => { if (confirmCallback) confirmCallback(); closeConfirm(); });
dom.confirmBackdrop.addEventListener('click', (e) => { if (e.target === dom.confirmBackdrop) closeConfirm(); });


// ======================== TOAST ========================

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 2600);
}


// ======================== UTILITIES ========================

function normalizeWord(v) { return v.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, ''); }
function normalizeSpace(s) { return s.replace(/\s+/g, ' ').trim(); }
function looksEnglish(s) { return (s.match(/[A-Za-z]/g)||[]).length >= 8 && cjkRatio(s) < 0.25; }
function looksChinese(s) { return cjkRatio(s) >= 0.25; }
function cjkRatio(s) {
  const chars = s.replace(/\s/g, '');
  if (!chars.length) return 0;
  return (chars.match(/[\u4e00-\u9fff]/g)||[]).length / chars.length;
}
function pickTitle(filename, sections) {
  for (const s of sections.slice(0, 5)) {
    if (s.english && s.english.length >= 5 && s.english.length <= 120) return s.english;
  }
  return filename.replace(/\.[^.]+$/, '');
}
function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = ((h << 5) - h) + str.charCodeAt(i); h |= 0; }
  return (h >>> 0).toString(16).slice(0, 12);
}
function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}
function escapeRegex(str) { return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function formatDate(iso) {
  if (!iso) return '未知时间';
  try {
    const d = new Date(iso), now = new Date(), diff = now - d;
    const mins = Math.floor(diff/60000), hours = Math.floor(diff/3600000), days = Math.floor(diff/86400000);
    if (mins < 1) return '刚刚';
    if (mins < 60) return `${mins} 分钟前`;
    if (hours < 24) return `${hours} 小时前`;
    if (days < 7) return `${days} 天前`;
    if (days < 365) return `${d.getMonth()+1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日`;
  } catch { return '未知时间'; }
}


// ======================== START ========================

init();
