// Private service state. None of these rows are Academy records or login credentials.
export const integrationSchema = `
  CREATE TABLE IF NOT EXISTS integration_sheet (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), file TEXT NOT NULL,
    title TEXT NOT NULL, version INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS integration_archives (
    id TEXT PRIMARY KEY, month TEXT NOT NULL, file TEXT NOT NULL, title TEXT NOT NULL,
    actor TEXT NOT NULL, saved TEXT NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
    UNIQUE(file,month)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS integration_reviews (
    id TEXT PRIMARY KEY, lesson TEXT NOT NULL, student TEXT NOT NULL,
    actor TEXT NOT NULL, saved TEXT NOT NULL, evidence TEXT NOT NULL CHECK(json_valid(evidence)),
    explanation TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS integration_zoom_attempts (
    lesson TEXT PRIMARY KEY, attempt TEXT NOT NULL UNIQUE,
    actor TEXT NOT NULL, started INTEGER NOT NULL, meeting TEXT
  ) STRICT;
`
