// src-tauri/src/commands.rs
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::PathBuf;
use zip::ZipArchive;
use zip::ZipWriter;
use zip::write::FileOptions;

#[tauri::command]
pub fn read_file(path: String) -> Result<Vec<u8>, String> {
    fs::read(PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(PathBuf::from(path), data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_file_chunk(path: String, offset: usize, size: usize) -> Result<Vec<u8>, String> {
    let data = fs::read(PathBuf::from(&path)).map_err(|e| e.to_string())?;
    // clamp 边界，避免 offset > len 或 offset+size 越界时切片 panic
    let start = offset.min(data.len());
    let end = offset.saturating_add(size).min(data.len());
    Ok(data[start..end].to_vec())
}

#[tauri::command]
pub fn file_size(path: String) -> Result<usize, String> {
    Ok(fs::metadata(PathBuf::from(path)).map_err(|e| e.to_string())?.len() as usize)
}

#[tauri::command]
pub fn file_exists(path: String) -> Result<bool, String> {
    Ok(std::path::PathBuf::from(path).exists())
}

#[tauri::command]
pub fn write_file_append(path: String, data: Vec<u8>) -> Result<(), String> {
    use std::io::Write;
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(PathBuf::from(path))
        .map_err(|e| e.to_string())?;
    f.write_all(&data).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn proxy_local(url: String, body: String) -> Result<String, String> {
    // 严格校验：解析 URL 后仅允许 localhost / 127.0.0.1 主机名
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("地址无效: {e}"))?;
    let host = parsed.host_str().ok_or_else(|| "地址缺少主机名".to_string())?;
    if !(host == "localhost" || host == "127.0.0.1") {
        return Err("仅允许 localhost 本地模型地址，已拒绝非本地请求".into());
    }
    // 使用解析后的 URL 对象，确保路径完整保留
    let client = reqwest::Client::new();
    let resp = client
        .post(parsed)
        .body(body)
        .header("Content-Type", "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    resp.text().await.map_err(|e| e.to_string())
}

// ===== 文档元数据脱敏（设计 Q3：Office/PDF 元数据尽力清除） =====

/// 把 XML 中指定标签的内容置空（保留标签本身，避免破坏结构）
fn blank_tag(s: &str, tag: &str) -> String {
    let open_start = format!("<{}", tag);
    let close = format!("</{}>", tag);
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while let Some(pos) = s[i..].find(&open_start) {
        let abs = i + pos;
        out.push_str(&s[i..abs]);
        match s[abs..].find('>') {
            Some(gt) => {
                let gt_abs = abs + gt;
                match s[gt_abs..].find(&close) {
                    Some(cp) => {
                        let close_abs = gt_abs + cp;
                        out.push_str(&s[abs..=gt_abs]); // <tag ...>
                        out.push_str(&s[close_abs..close_abs + close.len()]); // </tag>
                        i = close_abs + close.len();
                    }
                    None => {
                        out.push_str(&s[abs..=gt_abs]);
                        i = gt_abs + 1;
                    }
                }
            }
            None => {
                out.push_str(&s[abs..]);
                i = s.len();
            }
        }
    }
    out.push_str(&s[i..]);
    out
}

/// 把 XML 中指定属性的值置空（保留 attr="" 闭合引号）
fn blank_attr(s: &str, attr: &str) -> String {
    let pat = format!("{}=\"", attr);
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while let Some(pos) = s[i..].find(&pat) {
        let abs = i + pos;
        out.push_str(&s[i..abs + pat.len()]); // 含 attr="（闭合引号留在后面自然保留）
        match s[abs + pat.len()..].find('"') {
            Some(q) => {
                i = abs + pat.len() + q; // 指向闭合引号，使其保留在输出中
            }
            None => {
                i = s.len();
            }
        }
    }
    out.push_str(&s[i..]);
    out
}

/// 清除 OOXML（docx/xlsx/pptx）常见元数据作者/公司字段与批注作者
fn strip_ooxml_metadata(xml: &[u8]) -> Vec<u8> {
    let s = String::from_utf8_lossy(xml).to_string();
    let s = blank_tag(&s, "dc:creator");
    let s = blank_tag(&s, "dc:lastModifiedBy");
    let s = blank_tag(&s, "cp:lastModifiedBy");
    let s = blank_tag(&s, "dc:title");
    let s = blank_tag(&s, "Company");
    let s = blank_attr(&s, "w:author");
    let s = blank_attr(&s, "a:author");
    let s = blank_attr(&s, "author");
    s.into_bytes()
}

/// 清除 PDF Info 字典中的作者/创建者/标题等字段（尽力；压缩流内的不处理）
fn blank_pdf_key(s: &str, key: &str) -> String {
    let pat = format!("/{}", key);
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while let Some(pos) = s[i..].find(&pat) {
        let abs = i + pos;
        out.push_str(&s[i..abs + pat.len()]); // 含 /Key（保留整体）
        let rest = &s[abs + pat.len()..];
        let rest_trimmed = rest.trim_start();
        let consumed = rest.len() - rest_trimmed.len();
        out.push_str(&rest[..consumed]); // 保留定界符前的空白（如 "/Author (...)" 中的空格）
        i = abs + pat.len() + consumed; // 指向 '(' 或 '<' 等定界符
        if let Some(stripped) = rest_trimmed.strip_prefix('(') {
            // 字面量字符串 (...) 到下一个未转义 )，保留 '(' 与 ')'
            out.push('(');
            let mut depth = 0i32;
            let mut j = 0;
            let bytes = stripped.as_bytes();
            while j < bytes.len() {
                match bytes[j] as char {
                    '\\' => j += 2,
                    '(' => {
                        depth += 1;
                        j += 1;
                    }
                    ')' => {
                        if depth == 0 {
                            break;
                        }
                        depth -= 1;
                        j += 1;
                    }
                    _ => j += 1,
                }
            }
            i += 1 + j; // 跳过 '(' 与原值，指向 ')'
        } else if let Some(stripped) = rest_trimmed.strip_prefix('<') {
            // 十六进制 <...> 到下一个 >，保留 '<' 与 '>'
            out.push('<');
            if let Some(end) = stripped.find('>') {
                i += 1 + end; // 跳过 '<' 与原值，指向 '>'
            } else {
                i = s.len();
            }
        }
    }
    out.push_str(&s[i..]);
    out
}

fn strip_pdf_metadata(data: &[u8]) -> Vec<u8> {
    let s = String::from_utf8_lossy(data).to_string();
    let s = blank_pdf_key(&s, "Author");
    let s = blank_pdf_key(&s, "Creator");
    let s = blank_pdf_key(&s, "Producer");
    let s = blank_pdf_key(&s, "Title");
    let s = blank_pdf_key(&s, "Subject");
    s.into_bytes()
}

/// OOXML（zip）整体重写：对每个 .xml 条目清除元数据后重新打包
fn strip_ooxml_container(data: &[u8]) -> Result<Vec<u8>, String> {
    let reader = Cursor::new(data);
    let mut archive = ZipArchive::new(reader).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    {
        let mut writer = ZipWriter::new(Cursor::new(&mut buf));
        let options = FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            let name = file.name().to_string();
            let mut contents = Vec::new();
            file.read_to_end(&mut contents).map_err(|e| e.to_string())?;
            let processed = if name.ends_with(".xml") {
                strip_ooxml_metadata(&contents)
            } else {
                contents
            };
            writer.start_file(name, options).map_err(|e| e.to_string())?;
            writer.write_all(&processed).map_err(|e| e.to_string())?;
        }
        writer.finish().map_err(|e| e.to_string())?;
    }
    Ok(buf)
}

/// 清除文档元数据：docx/xlsx/pptx 走 zip 重写，pdf 走字节级 Info 字典清除。
/// 输出到同目录 `<原名>.cleaned.<扩展名>`，返回输出路径；无法识别的类型返回原路径。
#[tauri::command]
pub fn strip_document_metadata(path: String) -> Result<String, String> {
    let ext = PathBuf::from(&path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    let data = fs::read(PathBuf::from(&path)).map_err(|e| e.to_string())?;
    let out_data: Vec<u8> = match ext.as_str() {
        "docx" | "xlsx" | "pptx" => strip_ooxml_container(&data)?,
        "pdf" => strip_pdf_metadata(&data),
        _ => return Err(format!("不支持的文档类型: .{}", ext)),
    };
    let out_path = build_cleaned_path(&path);
    fs::write(PathBuf::from(&out_path), out_data).map_err(|e| e.to_string())?;
    Ok(out_path)
}

/// 生成 `<原名>.cleaned.<扩展名>` 路径
fn build_cleaned_path(path: &str) -> String {
    let p = PathBuf::from(path);
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = p.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_default();
    let parent = p.parent().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
    let base = if parent.is_empty() {
        format!("{}.cleaned", stem)
    } else {
        format!("{}/{}.cleaned", parent, stem)
    };
    if ext.is_empty() {
        base
    } else {
        format!("{}.{}", base, ext)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blank_tag_removes_content() {
        assert_eq!(blank_tag("<dc:creator>Alice</dc:creator>", "dc:creator"), "<dc:creator></dc:creator>");
    }

    #[test]
    fn blank_tag_keeps_attributes() {
        assert_eq!(
            blank_tag("<dc:creator x=\"1\">Alice</dc:creator>", "dc:creator"),
            "<dc:creator x=\"1\"></dc:creator>"
        );
    }

    #[test]
    fn blank_attr_empties_value() {
        assert_eq!(blank_attr("w:author=\"Bob\" end", "w:author"), "w:author=\"\" end");
    }

    #[test]
    fn blank_pdf_key_handles_literal_string() {
        assert_eq!(blank_pdf_key("/Author (John Doe) more", "Author"), "/Author () more");
    }

    #[test]
    fn blank_pdf_key_skips_escaped_parens() {
        assert_eq!(blank_pdf_key("/Title (Hello \\(World\\))", "Title"), "/Title ()");
    }

    #[test]
    fn build_cleaned_path_appends_suffix() {
        assert_eq!(build_cleaned_path("/a/b.docx"), "/a/b.cleaned.docx");
        assert_eq!(build_cleaned_path("report.pdf"), "report.cleaned.pdf");
    }

    #[test]
    fn strip_ooxml_metadata_clears_creator() {
        let xml = b"<cp:coreProperties><dc:creator>Alice</dc:creator><dc:title>T</dc:title></cp:coreProperties>";
        let out = strip_ooxml_metadata(xml);
        let s = String::from_utf8(out).unwrap();
        assert!(s.contains("<dc:creator></dc:creator>"));
        assert!(s.contains("<dc:title></dc:title>"));
    }
}
