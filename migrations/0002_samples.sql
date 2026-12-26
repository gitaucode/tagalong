-- Marks made-up people that only exist to show how the site looks. Hidden once APP_ENV is "live".
ALTER TABLE users ADD COLUMN sample INTEGER NOT NULL DEFAULT 0;
