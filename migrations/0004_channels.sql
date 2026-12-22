-- Channels: LinkedIn as a platform, a caption per channel, and whether a LinkedIn post goes out from the company page or a personal profile.
ALTER TABLE posts ADD COLUMN caption_linkedin TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN caption_tiktok TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN linkedin_as TEXT NOT NULL DEFAULT 'page'; -- page | personal | both
