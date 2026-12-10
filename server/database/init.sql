-- Database blueprint: enables PostGIS spatial engine, defines custom enums,
-- creates tables (users, posts, reports, verifications), and builds GIST spatial index for radius queries.

-- 1. Enable PostGIS Extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 2. Define Enum Types
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('USER', 'MODERATOR');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE post_category AS ENUM (
        'ALERT', 'TRAFFIC', 'NEWS', 'EVENT', 
        'ANNOUNCEMENT', 'LOST_FOUND', 'COMMUNITY'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE post_status AS ENUM ('ACTIVE', 'PENDING_REVIEW', 'FLAGGED', 'REMOVED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE report_reason AS ENUM (
        'SPAM', 'MISINFORMATION', 'HARASSMENT', 
        'HATE_SPEECH', 'INAPPROPRIATE_CONTENT', 'OUTDATED_INFO', 'OTHER'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE report_status AS ENUM ('PENDING', 'RESOLVED_REMOVED', 'RESOLVED_DISMISSED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE verification_vote AS ENUM ('CONFIRM', 'REJECT', 'NOT_SEEN');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 3. Create Users Table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role user_role DEFAULT 'USER',
    reputation_score INT DEFAULT 50 CHECK (reputation_score BETWEEN 0 AND 100),
    is_verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 4. Create Posts Table with PostGIS Geography Point
CREATE TABLE IF NOT EXISTS posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    category post_category NOT NULL,
    location GEOGRAPHY(Point, 4326) NOT NULL,
    locality_name VARCHAR(150),
    image_url TEXT,
    status post_status DEFAULT 'ACTIVE',
    event_date TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    confirmations_count INT DEFAULT 0,
    reports_count INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade databases created before event_date existed
ALTER TABLE posts ADD COLUMN IF NOT EXISTS event_date TIMESTAMP WITH TIME ZONE;

-- Crucial Spatial Index (GIST) for Fast Proximity Queries
CREATE INDEX IF NOT EXISTS idx_posts_location ON posts USING GIST(location);
CREATE INDEX IF NOT EXISTS idx_posts_status_created ON posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);

-- 5. Create Reports Table
CREATE TABLE IF NOT EXISTS reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason report_reason NOT NULL,
    description TEXT,
    status report_status DEFAULT 'PENDING',
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_user_post_report UNIQUE (post_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);

-- 6. Create Post Verifications Table
CREATE TABLE IF NOT EXISTS post_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vote verification_vote NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_user_post_verification UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_post_verifications_post ON post_verifications(post_id);

-- 7. Auto-flag trigger: update reports_count and flag a post after 3 unique reports
CREATE OR REPLACE FUNCTION handle_new_report()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE posts
  SET reports_count = reports_count + 1,
      status = CASE
        WHEN status = 'ACTIVE' AND reports_count + 1 >= 3 THEN 'FLAGGED'::post_status
        ELSE status
      END,
      updated_at = CURRENT_TIMESTAMP
  WHERE id = NEW.post_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_report_inserted ON reports;
CREATE TRIGGER trg_report_inserted
AFTER INSERT ON reports
FOR EACH ROW
EXECUTE FUNCTION handle_new_report();

--8  Auto-update updated_at on every UPDATE
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_posts_updated_at ON posts;
CREATE TRIGGER trg_posts_updated_at
BEFORE UPDATE ON posts
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

--  Extra indexes for the feed and "my posts"
CREATE INDEX IF NOT EXISTS idx_posts_expires_at ON posts(expires_at);
CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id);

-- 9. Reset reports when a flagged post is approved 
CREATE OR REPLACE FUNCTION reset_reports_on_approve()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'FLAGGED' AND NEW.status = 'ACTIVE' THEN
    NEW.reports_count = 0;

    UPDATE reports
    SET status = 'RESOLVED_DISMISSED',
        reviewed_at = CURRENT_TIMESTAMP
    WHERE post_id = NEW.id AND status = 'PENDING';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_posts_reset_reports ON posts;
CREATE TRIGGER trg_posts_reset_reports
BEFORE UPDATE ON posts
FOR EACH ROW
EXECUTE FUNCTION reset_reports_on_approve();

-- 10. Create User Warnings Audit Table
CREATE TABLE IF NOT EXISTS user_warnings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    moderator_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reason TEXT,
    points_deducted INTEGER NOT NULL
        CHECK (points_deducted BETWEEN 1 AND 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_warnings_user_created
    ON user_warnings (user_id, created_at DESC);
