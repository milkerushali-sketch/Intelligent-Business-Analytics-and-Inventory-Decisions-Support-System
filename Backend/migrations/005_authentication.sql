CREATE TABLE app_users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT app_users_email_normalized_check
    CHECK (email = LOWER(email) AND BTRIM(email) <> '')
);

CREATE TABLE business_memberships (
  user_id BIGINT NOT NULL,
  business_id BIGINT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'viewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, business_id),
  CONSTRAINT business_memberships_user_fk
    FOREIGN KEY (user_id) REFERENCES app_users (id)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT business_memberships_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE UNIQUE INDEX business_memberships_one_owner_idx
  ON business_memberships (business_id)
  WHERE role = 'owner';
CREATE INDEX business_memberships_business_user_idx
  ON business_memberships (business_id, user_id)
  WHERE is_active = TRUE;

CREATE TABLE user_sessions (
  sid VARCHAR NOT NULL PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX user_sessions_expire_idx ON user_sessions (expire);
