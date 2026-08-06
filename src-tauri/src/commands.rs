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
    let end = (offset + size).min(data.len());
    Ok(data[offset..end].to_vec())
}

#[tauri::command]
pub fn file_size(path: String) -> Result<usize, String> {
    Ok(fs::metadata(PathBuf::from(path)).map_err(|e| e.to_string())?.len() as usize)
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
