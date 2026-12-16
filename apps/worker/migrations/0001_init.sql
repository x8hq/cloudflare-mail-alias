-- mail-alias 0.1.0: the whole schema. Later changes go into new numbered
-- files (0002_..., 0003_...); never edit an applied one.
--
-- Our own tables keep times as Unix seconds (integer). The account tables
-- (user, session, account, verification, passkey, rate_limit) belong to
-- better-auth, which writes times as ISO 8601 text and booleans as 0/1.

CREATE TABLE user (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    email_verified INTEGER NOT NULL DEFAULT 0,
    image TEXT,
    role TEXT,
    banned INTEGER DEFAULT 0,
    ban_reason TEXT,
    ban_expires TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE session (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    impersonated_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX session_user ON session(user_id);

CREATE TABLE account (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    access_token TEXT,
    refresh_token TEXT,
    id_token TEXT,
    access_token_expires_at TEXT,
    refresh_token_expires_at TEXT,
    scope TEXT,
    password TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX account_user ON account(user_id);

CREATE TABLE verification (
    id TEXT PRIMARY KEY,
    identifier TEXT NOT NULL,
    value TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX verification_identifier ON verification(identifier);

CREATE TABLE passkey (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    name TEXT,
    public_key TEXT NOT NULL,
    credential_id TEXT NOT NULL,
    counter INTEGER NOT NULL,
    device_type TEXT NOT NULL,
    backed_up INTEGER NOT NULL,
    transports TEXT,
    aaguid TEXT,
    created_at TEXT
);
CREATE INDEX passkey_user ON passkey(user_id);
CREATE INDEX passkey_credential ON passkey(credential_id);

CREATE TABLE rate_limit (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    count INTEGER NOT NULL,
    last_request INTEGER NOT NULL
);

-- Domains this Worker receives mail for (its catch-all target).
CREATE TABLE domains (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    shared INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

-- Mailboxes aliases forward to. user_id NULL: managed with the ADMIN_TOKEN.
CREATE TABLE destinations (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    verified_at INTEGER,
    verification_hash TEXT,
    verification_sent_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX destinations_user_email ON destinations(user_id, email);
CREATE UNIQUE INDEX destinations_token_email ON destinations(email) WHERE user_id IS NULL;
CREATE INDEX destinations_email ON destinations(email);
CREATE INDEX destinations_verification_hash ON destinations(verification_hash)
    WHERE verification_hash IS NOT NULL;

CREATE TABLE aliases (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
    address TEXT NOT NULL UNIQUE,
    domain_id TEXT NOT NULL REFERENCES domains(id),
    destination_id TEXT NOT NULL REFERENCES destinations(id),
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    forwarded_count INTEGER NOT NULL DEFAULT 0,
    blocked_count INTEGER NOT NULL DEFAULT 0,
    sent_count INTEGER NOT NULL DEFAULT 0,
    last_email_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX aliases_domain_created ON aliases(domain_id, created_at);
CREATE INDEX aliases_user_created ON aliases(user_id, created_at);
CREATE INDEX aliases_destination ON aliases(destination_id);

-- Addresses of deleted aliases: only their previous owner (or an admin) may
-- create them again. user_id is not a foreign key: it outlives the account.
CREATE TABLE retired_addresses (
    address TEXT PRIMARY KEY,
    user_id TEXT,
    created_at INTEGER NOT NULL
);

-- Contacts of an alias. key is used in alias+=<key>@domain.
CREATE TABLE reverse_contacts (
    key TEXT PRIMARY KEY,
    alias_id TEXT NOT NULL REFERENCES aliases(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    replyable INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX reverse_contacts_alias_email ON reverse_contacts(alias_id, email);

-- Message-IDs of mail the owner sent from an alias, so both sides keep threads.
CREATE TABLE message_ids (
    id TEXT PRIMARY KEY,
    alias_id TEXT NOT NULL REFERENCES aliases(id) ON DELETE CASCADE,
    original TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX message_ids_alias_original ON message_ids(alias_id, original);

-- Confirmation emails sent for destinations, to limit them.
CREATE TABLE verification_mails (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX verification_mails_user ON verification_mails(user_id, created_at);
CREATE INDEX verification_mails_email ON verification_mails(email, created_at);

-- Keys for password managers: they may only create aliases.
CREATE TABLE api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    start TEXT NOT NULL,
    destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    domain_id TEXT REFERENCES domains(id) ON DELETE SET NULL,
    format TEXT NOT NULL,
    last_used_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX api_keys_user ON api_keys(user_id);

-- Mail the Worker could not handle as usual, for the daily summary.
CREATE TABLE delivery_issues (
    id TEXT PRIMARY KEY,
    alias_id TEXT NOT NULL REFERENCES aliases(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('forwarded', 'undelivered')),
    destination TEXT NOT NULL,
    sender TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    reported_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX delivery_issues_alias ON delivery_issues(alias_id);
CREATE INDEX delivery_issues_created ON delivery_issues(created_at);
CREATE INDEX delivery_issues_unreported ON delivery_issues(destination, created_at)
    WHERE reported_at IS NULL;

-- Messages each account sent from its aliases, per UTC day.
CREATE TABLE send_usage (
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);
