-- Runs once, the first time the database container starts.
-- Creates a separate database used only by automated tests, so tests never touch development data.
CREATE DATABASE ifali_sms_test OWNER ifali;
