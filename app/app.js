/* ========================================================================
   英语精读阅读器 — Main Application
   ======================================================================== */

// ======================== DATA STORE ========================

const Store = {
  _key: (name) => `reader:${name}`,

  // --- Articles ---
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
    // Also clean up progress
    const progress = this.getAllProgress();
    delete progress[id];
    localStorage.setItem(this._key('progress'), JSON.stringify(progress));
  },

  // --- Reading Progress ---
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

  // --- Favorites ---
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
  _progressTimer: null
};


// ======================== DOM REFS ========================

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const dom = {
  // Views
  bookshelfView: $('#bookshelfView'),
  readerView: $('#readerView'),
  vocabView: $('#vocabView'),
  // Bookshelf
  bookshelf: $('#bookshelf'),
  importBtn: $('#importBtn'),
  fileInput: $('#fileInput'),
  // Reader
  backButton: $('#backButton'),
  articleTitle: $('#articleTitle'),
  progressText: $('#progressText'),
  progressBar: $('#progressBar'),
  reader: $('#reader'),
  // Vocabulary
  vocabSearch: $('#vocabSearch'),
  vocabStats: $('#vocabStats'),
  vocabFullList: $('#vocabFullList'),
  // Word Sheet
  wordBackdrop: $('#wordBackdrop'),
  wordSheet: $('#wordSheet'),
  wordTitle: $('#wordTitle'),
  wordDefinition: $('#wordDefinition'),
  wordContext: $('#wordContext'),
  favoriteWord: $('#favoriteWord'),
  closeWord: $('#closeWord'),
  // Bottom Nav
  bottomNav: $('#bottomNav'),
  navBookshelf: $('#navBookshelf'),
  navVocab: $('#navVocab'),
  // Confirm
  confirmBackdrop: $('#confirmBackdrop'),
  confirmTitle: $('#confirmTitle'),
  confirmDesc: $('#confirmDesc'),
  confirmCancel: $('#confirmCancel'),
  confirmOk: $('#confirmOk'),
  // Toast
  toast: $('#toast')
};


// ======================== INIT ========================

async function init() {
  await ensureSampleData();
  navigateTo('bookshelf');
  bindGlobalEvents();
}

async function ensureSampleData() {
  const articles = Store.getArticles();
  if (Object.keys(articles).length > 0) return;

  // Load sample article on first launch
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

  // Fallback inline sample
  const fallback = createFallbackSample();
  Store.saveArticle(fallback);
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
      { word: 'focused', definition: 'adj. 注意力集中的；目标明确的', sourcePage: 1 },
      { word: 'fluid', definition: 'adj. 流畅的；自然顺滑的', sourcePage: 1 },
      { word: 'glossary', definition: 'n. 词汇表；术语表', sourcePage: 2 },
      { word: 'highlights', definition: 'v. 标出；突出显示', sourcePage: 2 }
    ]
  };
}


// ======================== ROUTING ========================

function navigateTo(view, params = {}) {
  // Hide all views
  dom.bookshelfView.classList.remove('active-view');
  dom.readerView.classList.remove('active-view');
  dom.vocabView.classList.remove('active-view');

  // Update nav
  dom.navBookshelf.classList.remove('active');
  dom.navVocab.classList.remove('active');

  // Show/hide FAB and nav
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
  // Bottom nav
  dom.navBookshelf.addEventListener('click', () => navigateTo('bookshelf'));
  dom.navVocab.addEventListener('click', () => navigateTo('vocabulary'));

  // Import
  dom.importBtn.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', handleFileImport);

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
        <div class="empty-desc">点击右下角 + 按钮导入已解析的 JSON 文件，开始精读之旅</div>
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


// ======================== FILE IMPORT ========================

async function handleFileImport(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  let importedCount = 0;

  for (const file of files) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      // Validate basic structure
      if (!data.sections || !Array.isArray(data.sections)) {
        showToast(`「${file.name}」格式不正确`);
        continue;
      }

      // Assign id and importedAt if missing
      if (!data.id) data.id = 'import_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      if (!data.importedAt) data.importedAt = new Date().toISOString();
      if (!data.glossary) data.glossary = [];

      Store.saveArticle(data);
      importedCount++;
    } catch (err) {
      showToast(`「${file.name}」解析失败`);
    }
  }

  // Reset file input so same file can be re-imported
  e.target.value = '';

  if (importedCount > 0) {
    showToast(`成功导入 ${importedCount} 篇文章`);
    renderBookshelf();
  }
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
  // Clean up previous observer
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

  // Debounce saving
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

  // Scroll to last position after render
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

  // Highlight the word in context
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

  // Filter by search query
  if (query) {
    words = words.filter(w =>
      w.word.toLowerCase().includes(query) ||
      w.definition.toLowerCase().includes(query)
    );
  }

  // Stats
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

  // List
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

    // Jump to source article
    const gotoBtn = card.querySelector('.goto-btn');
    if (gotoBtn) {
      gotoBtn.addEventListener('click', () => {
        const article = Store.getArticle(item.articleId);
        if (!article) {
          showToast('源文章已被删除');
          return;
        }
        navigateTo('reader', { articleId: item.articleId });
        // Scroll to section after render
        requestAnimationFrame(() => {
          setTimeout(() => {
            const section = document.getElementById(item.sectionId);
            if (section) {
              section.scrollIntoView({ behavior: 'smooth', block: 'center' });
              section.style.outline = '2px solid var(--accent)';
              section.style.outlineOffset = '8px';
              section.style.borderRadius = 'var(--r-sm)';
              setTimeout(() => {
                section.style.outline = 'none';
              }, 2500);
            }
          }, 300);
        });
      });
    }

    // Delete (unfavorite)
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
  }, 2200);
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
