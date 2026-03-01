const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "catalogo.db");
const SCHEMA_FILE = path.join(ROOT, "db", "schema.sql");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_FILE);
const schema = fs.readFileSync(SCHEMA_FILE, "utf8");
db.exec(schema);

try {
  db.exec("ALTER TABLE products ADD COLUMN imagem TEXT");
} catch (_) {
  // Column already exists — safe to ignore
}

db.close();

console.log(`Banco inicializado em ${DB_FILE}`);

