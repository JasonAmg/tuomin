// src/engine/officeContent.ts
// Office 文档（docx/pptx）正文内容脱敏：
// - 在前端用 JSZip 解压/修改/重新打包，不依赖后端命令；
// - docx: 处理 word/document.xml 中的 <w:t> 文本节点；
// - pptx: 处理 ppt/slides/slide*.xml 中的 <a:t> 文本节点；
// - 同时清除 docProps/core.xml 中的作者/最后修改者等元数据（best-effort）。
//
// 限制：
// - 旧版 .doc（二进制）暂不处理；
// - 只替换文本节点中的纯文本内容，保留原有样式、图片、版式；
// - 极端复杂的文档（修订、批注、嵌入对象）可能漏改，建议处理后人工抽查。
import JSZip from 'jszip';

type MaskFn = (text: string) => string;

/** 判断元素标签名是否匹配（支持命名空间前缀） */
function tagIs(el: Element, localName: string): boolean {
  return el.tagName === localName || el.tagName.endsWith(`:${localName}`);
}

/** 递归遍历 XML 文档，替换指定标签的文本内容 */
function maskXmlText(xml: string, localName: string, maskFn: MaskFn): string {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const doc = parser.parseFromString(xml, 'application/xml');

  // DOMParser 遇到解析错误时会生成 <parsererror>；这里简单跳过，不阻断主流程。
  const walk = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (tagIs(el, localName)) {
        const original = el.textContent ?? '';
        if (original) {
          const masked = maskFn(original);
          if (masked !== original) el.textContent = masked;
        }
      } else {
        for (const child of Array.from(el.childNodes)) walk(child);
      }
    }
  };
  walk(doc.documentElement);
  return serializer.serializeToString(doc);
}

/** 清除 docProps/core.xml 中的常见元数据字段 */
function stripCoreXml(xml: string): string {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const doc = parser.parseFromString(xml, 'application/xml');
  const clearTags = ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject', 'cp:keywords', 'dc:description'];
  for (const tag of clearTags) {
    const nodes = doc.getElementsByTagName(tag);
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].textContent = '';
    }
  }
  return serializer.serializeToString(doc);
}

async function loadXml(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path);
  if (!f) return null;
  return f.async('string');
}

async function writeFile(zip: JSZip, path: string, content: string | Uint8Array) {
  zip.file(path, content);
}

/** 处理 docx：替换正文文本 + 清除 core.xml 元数据 */
export async function processDocx(bytes: Uint8Array, maskFn: MaskFn): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);

  const documentXml = await loadXml(zip, 'word/document.xml');
  if (!documentXml) throw new Error('word/document.xml 不存在，可能不是标准 docx 文件');

  const maskedDocumentXml = maskXmlText(documentXml, 't', maskFn);
  writeFile(zip, 'word/document.xml', maskedDocumentXml);

  // 顺带清除作者等元数据
  const coreXml = await loadXml(zip, 'docProps/core.xml');
  if (coreXml) {
    writeFile(zip, 'docProps/core.xml', stripCoreXml(coreXml));
  }

  return zip.generateAsync({ type: 'uint8array' });
}

/** 处理 pptx：替换所有 slide 中的文本 + 清除 core.xml 元数据 */
export async function processPptx(bytes: Uint8Array, maskFn: MaskFn): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);

  const slideFiles = Object.keys(zip.files).filter(
    (name) => name.startsWith('ppt/slides/slide') && name.endsWith('.xml'),
  );
  if (slideFiles.length === 0) throw new Error('未找到 ppt/slides/slide*.xml，可能不是标准 pptx 文件');

  for (const path of slideFiles) {
    const xml = await loadXml(zip, path);
    if (!xml) continue;
    const maskedXml = maskXmlText(xml, 't', maskFn);
    writeFile(zip, path, maskedXml);
  }

  const coreXml = await loadXml(zip, 'docProps/core.xml');
  if (coreXml) {
    writeFile(zip, 'docProps/core.xml', stripCoreXml(coreXml));
  }

  return zip.generateAsync({ type: 'uint8array' });
}

/** 判断是否是受支持的内容脱敏 Office 扩展名 */
export function isOfficeContentDoc(p: string): boolean {
  const ext = p.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'docx' || ext === 'pptx';
}
