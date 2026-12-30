use crate::{Library, insert};
use rusqlite::{Connection, params};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::Path,
};
use tauri::State;

const MAGIC: &[u8] = b"QUIRE\x01";
const MB: usize = 1024 * 1024;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

// Length-prefixed fields keep peak memory proportional to one book. A final
// digest covers the framing, JSON and original bytes, including the end marker.
fn field(out: &mut impl Write, hash: &mut Sha256, bytes: &[u8], max: usize) -> Result<()> {
    if bytes.len() > max {
        return Err("Library record exceeds the backup size limit.".into());
    }
    let len = (bytes.len() as u32).to_le_bytes();
    out.write_all(&len)?;
    out.write_all(bytes)?;
    hash.update(len);
    hash.update(bytes);
    Ok(())
}

fn take(input: &mut impl Read, hash: &mut Sha256, max: usize) -> Result<Vec<u8>> {
    let mut len = [0; 4];
    input.read_exact(&mut len)?;
    hash.update(len);
    let size = u32::from_le_bytes(len) as usize;
    if size > max {
        return Err("Invalid backup record size.".into());
    }
    let mut bytes = vec![0; size];
    input.read_exact(&mut bytes)?;
    hash.update(&bytes);
    Ok(bytes)
}

fn snapshot(db: &Connection, palette: &str, out: &mut impl Write) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    let shelves: String = tx.query_row(
        "SELECT coalesce((SELECT value FROM settings WHERE name='shelves'),'[]')",
        [],
        |r| r.get(0),
    )?;
    if !valid_groups(
        &serde_json::from_str(palette)?,
        &serde_json::from_str(&shelves)?,
    ) {
        return Err("Cannot back up invalid categories or shelves.".into());
    }
    let mut hash = Sha256::new();
    out.write_all(MAGIC)?;
    field(out, &mut hash, palette.as_bytes(), MB)?;
    field(out, &mut hash, shelves.as_bytes(), 16 * MB)?;
    {
        let mut stmt = tx.prepare(
            "SELECT metadata,coalesce(data,'{}'),epub FROM books LEFT JOIN reading USING(id) ORDER BY books.rowid"
        )?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let meta = row.get_ref(0)?.as_str()?;
            let state = row.get_ref(1)?.as_str()?;
            let epub = row.get_ref(2)?.as_blob()?;
            if !valid_book(
                &serde_json::from_str(meta)?,
                &serde_json::from_str(state)?,
                epub,
            ) {
                return Err("Cannot back up an invalid book record.".into());
            }
            field(out, &mut hash, meta.as_bytes(), MB)?;
            field(out, &mut hash, state.as_bytes(), 64 * MB)?;
            field(out, &mut hash, epub, 100 * MB)?;
        }
    }
    field(out, &mut hash, &[], 0)?;
    out.write_all(&hash.finalize())?;
    tx.commit()?;
    Ok(())
}

fn strings(v: &Value, keys: &[&str]) -> bool {
    keys.iter().all(|key| v[key].is_string())
}

fn valid_groups(palette: &Value, shelves: &Value) -> bool {
    palette.as_array().is_some_and(|colors| {
        colors.len() == 6
            && colors.iter().all(|c| {
                c["name"].is_string()
                    && c["hex"].as_str().is_some_and(|s| {
                        s.len() == 7
                            && s.starts_with('#')
                            && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                    })
            })
    }) && shelves.as_array().is_some_and(|groups| {
        groups.iter().all(|s| {
            let f = &s["filter"];
            strings(s, &["id", "name"])
                && (f.is_null()
                    || (strings(
                        f,
                        &[
                            "query", "status", "rating", "tag", "genre", "author", "series",
                        ],
                    ) && f["favorite"].is_boolean()))
        })
    })
}

fn book_id(epub: &[u8]) -> String {
    Sha256::digest(epub)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn valid_book(meta: &Value, state: &Value, epub: &[u8]) -> bool {
    let Some(data) = state.as_object() else {
        return false;
    };
    if !epub.starts_with(b"PK\x03\x04")
        || !strings(meta, &["title", "author"])
        || !meta["added"].is_u64()
        || meta["id"] != book_id(epub)
    {
        return false;
    }
    for v in [meta, state] {
        for key in [
            "title",
            "author",
            "language",
            "publisher",
            "genre",
            "series",
            "status",
            "review",
            "tags",
            "location",
        ] {
            if v.get(key).is_some_and(|x| !x.is_string()) {
                return false;
            }
        }
        for key in ["cover", "customCover"] {
            if v.get(key).is_some_and(|x| {
                !x.as_str()
                    .is_some_and(|s| s.starts_with("data:image/jpeg;base64,"))
            }) {
                return false;
            }
        }
    }
    !["id", "added", "cover"]
        .iter()
        .any(|key| data.contains_key(*key))
        && ["marks", "sessions", "shelfIds"]
            .iter()
            .all(|key| meta.get(*key).is_none())
        && ["rating", "progress", "opened"]
            .iter()
            .all(|key| data.get(*key).is_none_or(Value::is_number))
        && data.get("favorite").is_none_or(Value::is_boolean)
        && data.get("shelfIds").is_none_or(|ids| {
            ids.as_array()
                .is_some_and(|a| a.iter().all(Value::is_string))
        })
        && data.get("marks").is_none_or(|marks| {
            marks.as_array().is_some_and(|a| {
                a.iter().all(|m| {
                    strings(m, &["value", "quote"])
                        && m["index"].is_u64()
                        && ["note", "chapter", "kind"]
                            .iter()
                            .all(|k| m.get(*k).is_none_or(Value::is_string))
                        && m.get("color")
                            .is_none_or(|c| c.as_u64().is_some_and(|n| n < 6))
                        && m.get("created").is_none_or(Value::is_number)
                })
            })
        })
        && data.get("sessions").is_none_or(|sessions| {
            sessions.as_array().is_some_and(|a| {
                a.iter().all(|s| {
                    ["start", "ms", "from", "to"]
                        .iter()
                        .all(|k| s[*k].is_number())
                })
            })
        })
}

fn restore(db: &Connection, input: &mut impl Read) -> Result<String> {
    let mut magic = [0; MAGIC.len()];
    input.read_exact(&mut magic)?;
    if magic != MAGIC {
        return Err("Unsupported Quire backup.".into());
    }
    let mut hash = Sha256::new();
    let palette = String::from_utf8(take(input, &mut hash, MB)?)?;
    let shelves = String::from_utf8(take(input, &mut hash, 16 * MB)?)?;
    if !valid_groups(
        &serde_json::from_str(&palette)?,
        &serde_json::from_str(&shelves)?,
    ) {
        return Err("Invalid categories or shelves.".into());
    }
    let tx = db.unchecked_transaction()?;
    tx.execute("DELETE FROM books", [])?;
    tx.execute(
        "INSERT OR REPLACE INTO settings VALUES('shelves',?1)",
        [shelves],
    )?;
    loop {
        let metadata = String::from_utf8(take(input, &mut hash, MB)?)?;
        if metadata.is_empty() {
            break;
        }
        let state = String::from_utf8(take(input, &mut hash, 64 * MB)?)?;
        let epub = take(input, &mut hash, 100 * MB)?;
        let meta: Value = serde_json::from_str(&metadata)?;
        if !valid_book(&meta, &serde_json::from_str(&state)?, &epub)
            || !insert(&tx, &metadata, &epub)?
        {
            return Err("Invalid or duplicate book in backup.".into());
        }
        tx.execute(
            "INSERT INTO reading VALUES(?1,?2)",
            params![meta["id"].as_str(), state],
        )?;
    }
    let mut checksum = [0; 32];
    input.read_exact(&mut checksum)?;
    if checksum != hash.finalize()[..] || input.read(&mut [0])? != 0 {
        return Err("Backup failed its integrity check.".into());
    }
    tx.commit()?;
    Ok(palette)
}

fn publish(db: &Connection, palette: &str, path: &Path) -> Result<()> {
    let temp = path.with_added_extension("partial");
    let mut file = File::create_new(&temp)?;
    let result = (move || -> Result<()> {
        snapshot(db, palette, &mut file)?;
        file.sync_all()?;
        Ok(())
    })()
    .and_then(|_| Ok(fs::rename(&temp, path)?));
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

fn picker() -> rfd::AsyncFileDialog {
    rfd::AsyncFileDialog::new().add_filter("Quire library", &["quire"])
}

#[tauri::command]
pub async fn backup_library(
    db: State<'_, Library>,
    palette: String,
    date: String,
) -> std::result::Result<bool, String> {
    let stamp: String = date
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '-')
        .take(10)
        .collect();
    let Some(file) = picker()
        .set_file_name(format!("Quire-{stamp}.quire"))
        .save_file()
        .await
    else {
        return Ok(false);
    };
    if !file
        .path()
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("quire"))
    {
        return Err("Choose a .quire filename.".into());
    }
    let conn = db.lock().map_err(|_| "Library unavailable")?;
    publish(&conn, &palette, file.path()).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn restore_library(
    db: State<'_, Library>,
) -> std::result::Result<Option<String>, String> {
    let Some(file) = picker().pick_file().await else {
        return Ok(None);
    };
    let confirmed = rfd::AsyncMessageDialog::new()
        .set_title("Replace your library?")
        .set_description(format!("Restore {}? This replaces all books, shelves, annotations, categories and reading history. Changes since this backup will be lost. Back up your current library first.", file.file_name()))
        .set_level(rfd::MessageLevel::Warning)
        .set_buttons(rfd::MessageButtons::OkCancel)
        .show().await;
    if confirmed != rfd::MessageDialogResult::Ok {
        return Ok(None);
    }
    let mut source = File::open(file.path()).map_err(|e| e.to_string())?;
    let conn = db.lock().map_err(|_| "Library unavailable")?;
    restore(&conn, &mut source)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_and_rollback() -> Result<()> {
        let db = Connection::open_in_memory()?;
        crate::init(&db)?;
        let epub = b"PK\x03\x04synthetic";
        let id = book_id(epub);
        let meta = serde_json::json!({"id":id,"title":"Test","author":"Author","added":1});
        let state = r#"{"marks":[{"value":"cfi","index":1,"quote":"text","note":"note"}],"progress":0.4,"shelfIds":["a"],"sessions":[{"start":1,"ms":10,"from":0,"to":0.4}]}"#;
        let shelves = r#"[{"id":"a","name":"Books"}]"#;
        let palette =
            Value::Array(vec![serde_json::json!({"name":"Red","hex":"#ee0000"}); 6]).to_string();
        insert(&db, &meta.to_string(), epub)?;
        db.execute("INSERT INTO reading VALUES(?1,?2)", params![id, state])?;
        db.execute("INSERT INTO settings VALUES('shelves',?1)", [shelves])?;
        // Exercise the desktop file format against a fresh profile, then reopen it.
        let dir = std::env::temp_dir().join(format!("quire-restore-{}", std::process::id()));
        fs::create_dir(&dir)?;
        let backup = dir.join("library.quire");
        let profile = dir.join("library.sqlite3");
        publish(&db, &palette, &backup)?;
        {
            let fresh = Connection::open(&profile)?;
            crate::init(&fresh)?;
            assert_eq!(restore(&fresh, &mut File::open(&backup)?)?, palette);
        }
        {
            let reopened = Connection::open(&profile)?;
            crate::init(&reopened)?;
            let mut original = vec![];
            let mut restored = vec![];
            snapshot(&db, &palette, &mut original)?;
            snapshot(&reopened, &palette, &mut restored)?;
            assert_eq!(restored, original);
        }
        fs::remove_dir_all(dir)?;
        let mut bytes = vec![];
        snapshot(&db, &palette, &mut bytes)?;
        db.execute_batch("DELETE FROM books; UPDATE settings SET value='[]';")?;
        insert(&db, r#"{"id":"existing"}"#, b"current book")?;
        db.execute(
            "INSERT INTO reading VALUES('existing','{\"progress\":0.9}')",
            [],
        )?;
        let mut broken = bytes.clone();
        *broken.last_mut().unwrap() ^= 1;
        for mut bad in [&broken[..], &bytes[..bytes.len() - 2], b"unknown"] {
            assert!(restore(&db, &mut bad).is_err());
            assert_eq!(
                db.query_row("SELECT data FROM reading WHERE id='existing'", [], |r| {
                    r.get::<_, String>(0)
                })?,
                r#"{"progress":0.9}"#
            );
            assert_eq!(
                db.query_row("SELECT value FROM settings", [], |r| r.get::<_, String>(0))?,
                "[]"
            );
        }
        assert_eq!(restore(&db, &mut bytes.as_slice())?, palette);
        assert_eq!(
            db.query_row("SELECT count(*) FROM books", [], |r| r.get::<_, i64>(0))?,
            1
        );
        assert_eq!(
            db.query_row("SELECT value FROM settings", [], |r| r.get::<_, String>(0))?,
            shelves
        );
        let (data, blob): (String, Vec<u8>) = db.query_row(
            "SELECT data,epub FROM books JOIN reading USING(id) WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(data, state);
        assert_eq!(blob, epub);
        Ok(())
    }
}
