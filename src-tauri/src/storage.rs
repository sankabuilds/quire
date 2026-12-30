use crate::Library;
use rusqlite::Connection;
use tauri::State;

#[derive(serde::Serialize)]
pub struct Usage {
    total: u64,
    reusable: u64,
    available: Option<u64>,
    files: Vec<(String, i64)>,
}

#[cfg(windows)]
fn available(db: &Connection) -> Option<u64> {
    use std::{os::windows::ffi::OsStrExt, path::Path, ptr};
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let dir = Path::new(db.path()?).parent()?;
    let path: Vec<_> = dir.as_os_str().encode_wide().chain([0]).collect();
    let mut bytes = 0;
    // The directory is NUL-terminated and the only requested output is a live u64.
    let ok =
        unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut bytes, ptr::null_mut(), ptr::null_mut()) };
    (ok != 0).then_some(bytes)
}

#[cfg(not(windows))]
fn available(_: &Connection) -> Option<u64> {
    None
}

fn page_bytes(db: &Connection) -> rusqlite::Result<(u64, u64)> {
    db.query_row(
        "SELECT page_count * page_size, freelist_count * page_size
         FROM pragma_page_count, pragma_page_size, pragma_freelist_count",
        [],
        |r| Ok((r.get::<_, i64>(0)? as u64, r.get::<_, i64>(1)? as u64)),
    )
}

fn usage(db: &Connection) -> rusqlite::Result<Usage> {
    let tx = db.unchecked_transaction()?;
    let (total, reusable) = page_bytes(&tx)?;
    // SQLite can measure BLOB lengths without loading the EPUBs.
    let files = tx
        .prepare("SELECT id,length(epub) FROM books")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    tx.commit()?;
    Ok(Usage {
        total,
        reusable,
        available: available(db),
        files,
    })
}

fn compact(db: &Connection) -> Result<u64, String> {
    let (before, reusable) = page_bytes(db).map_err(|e| e.to_string())?;
    if reusable == 0 {
        return Ok(0);
    }
    // VACUUM can temporarily need twice the current database size.
    if available(db).is_some_and(|free| free < before.saturating_mul(2)) {
        return Err("Not enough free space on the library drive to compact safely.".into());
    }
    db.execute_batch("VACUUM").map_err(|e| e.to_string())?;
    let (after, _) = page_bytes(db).map_err(|e| e.to_string())?;
    Ok(before.saturating_sub(after))
}

#[tauri::command]
pub async fn library_storage(db: State<'_, Library>) -> Result<Usage, String> {
    crate::with_db(db, usage)
}

#[tauri::command]
pub async fn compact_library(app: tauri::AppHandle) -> Result<u64, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let library = app.state::<Library>();
        let db = library.lock().map_err(|_| "Library unavailable")?;
        compact(&db)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_reports_file_size_change() -> Result<(), Box<dyn std::error::Error>> {
        use std::fs;
        let path =
            std::env::temp_dir().join(format!("quire-storage-{}.sqlite3", std::process::id()));
        fs::File::create_new(&path)?;
        let db = Connection::open(&path)?;
        crate::init(&db)?;
        crate::insert(&db, r#"{"id":"discard"}"#, &vec![0; 256 * 1024])?;
        db.execute("DELETE FROM books", [])?;
        let before = fs::metadata(&path)?.len();
        let report = usage(&db)?;
        assert_eq!(report.total, before);
        #[cfg(windows)]
        assert!(report.available.is_some());
        let saved = compact(&db)?;
        drop(db);
        let after = fs::metadata(&path)?.len();
        fs::remove_file(path)?;
        assert!(saved > 0);
        assert_eq!(before - after, saved);
        Ok(())
    }

    #[test]
    fn reclaim_preserves_books_state_and_settings() -> Result<(), Box<dyn std::error::Error>> {
        let db = Connection::open_in_memory()?;
        crate::init(&db)?;
        assert_eq!(compact(&db)?, 0);
        crate::insert(&db, r#"{"id":"keep"}"#, b"original")?;
        crate::insert(&db, r#"{"id":"remove"}"#, &vec![1; 512 * 1024])?;
        db.execute_batch(
            r#"INSERT INTO reading VALUES('keep','{"progress":0.5}');
               INSERT INTO settings VALUES('shelves','[]');
               INSERT INTO seen VALUES('test.epub','1');
               DELETE FROM books WHERE id='remove';"#,
        )?;
        let before = usage(&db)?;
        assert_eq!(before.files, vec![("keep".into(), 8)]);
        assert!(before.reusable > 0);
        let saved = compact(&db)?;
        let after = usage(&db)?;
        assert!(saved > 0);
        assert_eq!(saved, before.total - after.total);
        assert_eq!(after.reusable, 0);
        assert_eq!(after.files, before.files);
        let kept: bool = db.query_row(
            r#"SELECT epub=cast('original' AS BLOB) AND data='{"progress":0.5}'
               AND (SELECT value FROM settings WHERE name='shelves')='[]'
               AND (SELECT stamp FROM seen WHERE name='test.epub')='1'
               FROM books JOIN reading USING(id) WHERE id='keep'"#,
            [],
            |r| r.get(0),
        )?;
        assert!(kept);
        Ok(())
    }
}
