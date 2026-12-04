import Database from 'better-sqlite3';

const db = new Database('history.db', { verbose: console.log });

// Initialize database table
db.exec(`
  CREATE TABLE IF NOT EXISTS spotify_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    playlist_url TEXT NOT NULL,
    playlist_title TEXT NOT NULL,
    playlist_image TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

export default db;
