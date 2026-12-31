use rusqlite::{Connection, params};
mod backup;
mod folders;
mod storage;
use std::sync::Mutex;
use tauri::{
    Manager, State,
    ipc::{InvokeBody, Request, Response},
};

type Library = Mutex<Connection>;

fn init(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("PRAGMA foreign_keys=ON;")?;
    if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))? >= 1 {
        return Ok(());
    }
    // Separate frequently edited records from the original EPUB blobs.
    let tx = db.unchecked_transaction()?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS books (
        id TEXT PRIMARY KEY, metadata TEXT NOT NULL CHECK(json_valid(metadata)),
        epub BLOB NOT NULL, state TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(state))
    );
    CREATE TABLE reading (id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
      data TEXT NOT NULL CHECK(json_valid(data)));
    INSERT INTO reading SELECT id,state FROM books;
    CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE seen (name TEXT PRIMARY KEY, stamp TEXT NOT NULL);
    PRAGMA user_version=1;",
    )?;
    tx.commit()
}

fn with_db<T>(
    db: State<Library>,
    f: impl FnOnce(&Connection) -> rusqlite::Result<T>,
) -> Result<T, String> {
    let conn = db.lock().map_err(|_| "Library unavailable")?;
    f(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
async fn catalog(db: State<'_, Library>) -> Result<Vec<(String, String)>, String> {
    with_db(db, |conn| {
        let mut stmt = conn.prepare("SELECT metadata,coalesce(data,'{}') FROM books LEFT JOIN reading USING(id) ORDER BY books.rowid DESC")?;
        stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect()
    })
}

fn insert(conn: &Connection, metadata: &str, data: &[u8]) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "INSERT INTO books(id,metadata,epub) VALUES(json_extract(?1,'$.id'),?1,?2)
        ON CONFLICT(id) DO NOTHING",
        params![metadata, data],
    )? == 1)
}

#[tauri::command]
async fn import_book(db: State<'_, Library>, request: Request<'_>) -> Result<bool, String> {
    // A single binary message keeps the import atomic without base64 encoding.
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary data".into());
    };
    let end = bytes
        .iter()
        .take(1024 * 1024)
        .position(|&b| b == b'\n')
        .ok_or("Invalid metadata")?;
    let metadata = std::str::from_utf8(&bytes[..end]).map_err(|_| "Invalid metadata")?;
    let data = &bytes[end + 1..];
    if data.len() > 100 * 1024 * 1024 || !data.starts_with(b"PK\x03\x04") {
        return Err("Invalid EPUB".into());
    }
    with_db(db, |conn| insert(conn, metadata, data))
}

#[tauri::command]
async fn read_book(db: State<'_, Library>, id: String) -> Result<Response, String> {
    with_db(db, |conn| {
        conn.query_row("SELECT epub FROM books WHERE id=?1", [id], |row| {
            row.get::<_, Vec<u8>>(0)
        })
    })
    .map(Response::new)
}

#[tauri::command]
async fn save_states(db: State<'_, Library>, rows: Vec<(String, String)>) -> Result<(), String> {
    with_db(db, |conn| {
        let tx = conn.unchecked_transaction()?;
        for (id, state) in rows {
            tx.execute(
                "INSERT OR REPLACE INTO reading(id,data) VALUES(?1,?2)",
                params![id, state],
            )?;
        }
        tx.commit()
    })
}

#[tauri::command]
async fn remove_books(db: State<'_, Library>, ids: Vec<String>) -> Result<(), String> {
    with_db(db, |conn| {
        let tx = conn.unchecked_transaction()?;
        for id in ids {
            tx.execute("DELETE FROM books WHERE id=?1", [id])?;
        }
        tx.commit()
    })
}

#[tauri::command]
async fn shelves(db: State<'_, Library>, value: Option<String>) -> Result<String, String> {
    with_db(db, |conn| {
        if let Some(data) = value {
            conn.execute(
                "INSERT OR REPLACE INTO settings VALUES('shelves',?1)",
                [data],
            )?;
        }
        conn.query_row(
            "SELECT coalesce((SELECT value FROM settings WHERE name='shelves'),'[]')",
            [],
            |r| r.get(0),
        )
    })
}

#[tauri::command]
async fn export_book(db: State<'_, Library>, id: String, title: String) -> Result<bool, String> {
    let safe: String = title
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
        .take(100)
        .collect();
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Export original EPUB")
        .add_filter("EPUB", &["epub"])
        .set_file_name(format!("{safe}.epub"))
        .save_file()
        .await
    else {
        return Ok(false);
    };
    if !folders::is_epub(file.path()) {
        return Err("Choose an .epub filename".into());
    }
    let bytes = with_db(db, |conn| {
        conn.query_row("SELECT epub FROM books WHERE id=?1", [id], |row| {
            row.get::<_, Vec<u8>>(0)
        })
    })?;
    file.write(&bytes).await.map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn export_text(kind: String, format: String, content: String) -> Result<bool, String> {
    let label = match (kind.as_str(), format.as_str()) {
        ("annotations", "json" | "md") => "Annotations",
        ("dictionary history", "json" | "csv") => "Dictionary history",
        _ => return Err("Unsupported export format".into()),
    };
    let file = rfd::AsyncFileDialog::new()
        .set_title(format!("Export Quire {kind}"))
        .add_filter(label, &[format.as_str()])
        .set_file_name(format!("Quire {kind}.{format}"))
        .save_file()
        .await;
    let Some(file) = file else { return Ok(false) };
    if file.path().extension().and_then(|s| s.to_str()) != Some(format.as_str()) {
        return Err(format!("Choose a filename ending in .{format}"));
    }
    file.write(content.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}

fn search_url(template: &str, query: &str) -> Result<tauri::Url, String> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 500 {
        return Err("Select between 1 and 500 characters.".into());
    }
    let invalid = "Invalid search template.";
    let mut url = tauri::Url::parse(template).map_err(|_| invalid)?;
    if template.chars().count() > 2048
        || template.contains(char::is_whitespace)
        || template.contains('\\')
        || template.matches("{query}").count() != 1
        || url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid.into());
    }
    let params = url.query().ok_or(invalid)?;
    if !params.split('&').any(|pair| {
        pair.split_once('=')
            .is_some_and(|(key, value)| !key.is_empty() && value == "{query}")
    }) {
        return Err(invalid.into());
    }
    let params = params.to_owned();
    url.set_query(None);
    url.query_pairs_mut().append_pair("q", query);
    let encoded = url
        .query()
        .and_then(|q| q.strip_prefix("q="))
        .ok_or(invalid)?;
    url.set_query(Some(&params.replace("{query}", encoded)));
    Ok(url)
}

#[tauri::command]
fn search_web(template: String, query: String) -> Result<(), String> {
    let url = search_url(&template, &query)?;
    open::that(url.as_str()).map_err(|_| "Could not open the browser.".into())
}

#[test]
fn search_keeps_selection_in_one_query_parameter() {
    let text = "Destructive Shame & #1? café + https://example.invalid";
    let template = "https://example.org/find?term={query}";
    let url = search_url(template, text).unwrap();
    assert_eq!(url.origin().ascii_serialization(), "https://example.org");
    assert_eq!(url.query_pairs().count(), 1);
    assert_eq!(url.query_pairs().next().unwrap().1, text);
    assert!(url.fragment().is_none());
    assert!(search_url(template, " ").is_err());
    assert!(search_url(template, &"a".repeat(501)).is_err());
    for bad in [
        "file:///search?q={query}",
        "http://example.org/?q={query}",
        "https://user:pass@example.org/?q={query}",
        "https://example.org/{query}",
        "https://example.org/?q={query}&x={query}",
        "https://example.org/?q=fixed",
    ] {
        assert!(search_url(bad, text).is_err());
    }
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("library.sqlite3"))?;
            init(&conn)?;
            app.manage(Mutex::new(conn));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            search_web,
            backup::backup_library,
            backup::restore_library,
            storage::library_storage,
            storage::compact_library,
            catalog,
            import_book,
            read_book,
            save_states,
            remove_books,
            shelves,
            export_book,
            folders::watch_folder,
            folders::scan_folder,
            folders::folder_book,
            folders::mark_seen,
            export_text
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[test]
fn upgrade_preserves_state_and_removal_cascades() {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch(
        r#"CREATE TABLE books(id TEXT PRIMARY KEY, metadata TEXT, epub BLOB, state TEXT);
    INSERT INTO books VALUES('old','{}',X'00','{"marks":[1]}');"#,
    )
    .unwrap();
    init(&db).unwrap();
    init(&db).unwrap();
    assert_eq!(
        db.query_row("SELECT data FROM reading", [], |r| r.get::<_, String>(0))
            .unwrap(),
        r#"{"marks":[1]}"#
    );
    db.execute("DELETE FROM books", []).unwrap();
    assert_eq!(
        db.query_row("SELECT count(*) FROM reading", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        0
    );
}

#[test]
fn duplicate_import_preserves_original() {
    let db = Connection::open_in_memory().unwrap();
    init(&db).unwrap();
    let metadata = r#"{"id":"one"}"#;
    assert!(insert(&db, metadata, b"original").unwrap());
    assert!(!insert(&db, metadata, b"replacement").unwrap());
    assert_eq!(
        db.query_row("SELECT epub FROM books", [], |row| row.get::<_, Vec<u8>>(0))
            .unwrap(),
        b"original"
    );
}
