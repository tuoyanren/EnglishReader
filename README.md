# 英语精读阅读器

手机优先的英语精读 App 原型。用户导入杂志 PDF/DOCX 后，App 将内容重新排版为适合手机阅读的流式文章，把 PDF 词表与正文关联，降低阅读时查词成本。

## 功能

- **书架页**：展示已导入的所有文章，显示导入时间、阅读进度、词表数量
- **文章导入**：支持导入解析好的 JSON 文件（通过解析脚本生成）
- **阅读页**：英文段落展示、词表单词标红、中文翻译展开/收起
- **阅读进度**：自动记录阅读位置，重新打开时恢复进度
- **单词弹窗**：点击标红单词查看 PDF 词表解释和原文上下文
- **生词本**：收藏/取消收藏、搜索、跳转回原文位置
- **暗色模式**：跟随系统自动切换
- **本地存储**：所有数据保存在 localStorage

## 文件结构

- `app/` — 手机 Web 原型（HTML + CSS + JS）
- `data/sample-article.json` — 样例文章数据
- `data/article.json` — 真实文章数据（解析生成）
- `scripts/build_from_pdf.py` — PDF 转 JSON 预处理脚本（支持 OCR）
- `scripts/build_article.py` — DOCX+PDF 转 JSON 解析脚本
- `preprocess.bat` — Windows 便捷运行脚本
- `MVP需求说明.md` — 需求说明

## 快速开始

### 1. 启动本地服务器

```powershell
python -m http.server 4173
```

打开浏览器访问：`http://localhost:4173/app/`

### 2. 预处理 PDF（推荐）

将 PDF 转为 App 可导入的 JSON：

```powershell
# 方式一：使用便捷脚本
preprocess.bat "12.29 探访义乌.pdf"

# 方式二：直接运行 Python
python -X utf8 scripts/build_from_pdf.py --pdf "文件.pdf" --out data/article.json
```

然后在 App 书架页点击「+」导入生成的 JSON 文件。

### 3. 依赖

```powershell
pip install pypdf pdf2image rapidocr-onnxruntime
```

## 技术路线

当前为 Web 原型阶段，验证体验后将通过 Capacitor 打包为 Android APK。

- **前端**：纯 HTML + CSS + JavaScript（无框架）
- **数据存储**：localStorage（后续迁移 SQLite）
- **文档解析**：Python 脚本（pypdf + zipfile）
- **打包**：Capacitor（Web → APK）
