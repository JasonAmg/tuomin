// src-tauri/src/commands.rs
use std::fs;
use std::path::PathBuf;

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
    let client = reqwest::Client::new();
    let resp = client
        .post(&url)
        .body(body)
        .header("Content-Type", "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    resp.text().await.map_err(|e| e.to_string())
}
