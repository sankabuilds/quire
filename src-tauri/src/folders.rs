use super::{Library, with_db};
use rusqlite::{Connection, OptionalExtension};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tauri::{State, ipc::Response};

pub fn is_epub(path: &Path) -> bool {
    path.extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("epub"))
}
fn folder(conn: &Connection) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM settings WHERE name='folder'", [], |r| {
        r.get(0)
    })
    .optional()
}

#[tauri::command]
pub async fn watch_folder(
    db: State<'_, Library>,
    action: String,
) -> Result<Option<String>, String> {
    let path = match action.as_str() {
        "choose" => match rfd::AsyncFileDialog::new()
            .set_title("Watch a folder for EPUBs")
            .pick_folder()
            .await
        {
            Some(file) => Some(file.path().to_str().ok_or("Unsupported path")?.to_owned()),
            None => return with_db(db, folder),
        },
        "stop" => None,
        _ => return with_db(db, folder),
    };
    with_db(db, |conn| {
        let tx = conn.unchecked_transaction()?;
        if folder(&tx)? != path {
            tx.execute_batch("DELETE FROM seen; DELETE FROM settings WHERE name='folder';")?;
            if let Some(name) = &path {
                tx.execute("INSERT INTO settings VALUES('folder',?1)", [name])?;
            }
        }
        tx.commit()?;
        Ok(path)
    })
}

fn candidate(root: &Path, name: &str) -> Option<(PathBuf, String)> {
    let file = Path::new(name);
    if !is_epub(file) || file.file_name()?.to_str()? != name || name.contains(['/', '\\', ':']) {
        return None;
    }
    let path = root.join(file);
    let meta = fs::symlink_metadata(&path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let modified = meta
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_nanos();
    Some((path, format!("{}:{modified}", meta.len())))
}

#[tauri::command]
pub async fn scan_folder(db: State<'_, Library>) -> Result<Vec<(String, String)>, String> {
    let (root, seen) = with_db(db, |conn| {
        let mut stmt = conn.prepare("SELECT name,stamp FROM seen")?;
        let map = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<rusqlite::Result<HashMap<_, _>>>()?;
        Ok((folder(conn)?, map))
    })?;
    let Some(root) = root else { return Ok(vec![]) };
    let mut files = vec![];
    for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
        let name = entry.map_err(|e| e.to_string())?.file_name();
        let Some(name) = name.to_str() else { continue };
        if let Some((_, stamp)) = candidate(Path::new(&root), name) {
            if seen.get(name) != Some(&stamp) {
                files.push((name.to_owned(), stamp));
            }
        }
    }
    Ok(files)
}

#[tauri::command]
pub async fn folder_book(
    db: State<'_, Library>,
    name: String,
    stamp: String,
) -> Result<Response, String> {
    let root = with_db(db, folder)?.ok_or("Folder disabled")?;
    let (file, current) = candidate(Path::new(&root), &name).ok_or("Unavailable EPUB")?;
    if current != stamp {
        return Err("File changed during scan".into());
    }
    let mut bytes = Vec::new();
    const MAX: u64 = 100 * 1024 * 1024;
    fs::File::open(file)
        .and_then(|f| f.take(MAX + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX || !bytes.starts_with(b"PK\x03\x04") {
        return Err("Invalid or oversized EPUB".into());
    }
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn mark_seen(db: State<'_, Library>, name: String, stamp: String) -> Result<(), String> {
    with_db(db, |conn| {
        conn.execute("INSERT OR REPLACE INTO seen VALUES(?1,?2)", [name, stamp])
            .map(|_| ())
    })
}

#[test]
fn only_direct_epubs_are_candidates() {
    let root = std::env::temp_dir().join(format!("quire-test-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    fs::write(root.join("book.EPUB"), b"test").unwrap();
    assert!(candidate(&root, "book.EPUB").is_some());
    assert!(candidate(&root, "./book.EPUB").is_none());
    assert!(candidate(&root, "../book.EPUB").is_none());
    fs::remove_file(root.join("book.EPUB")).unwrap();
    fs::remove_dir(root).unwrap();
}
