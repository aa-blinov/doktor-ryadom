-- Legacy bearer secrets nothing reads any more: access codes stored in clear text, and the raw invite token column superseded by its digest. Dropping them keeps old secrets out of every future backup.
DROP TABLE IF EXISTS doctor_codes;
ALTER TABLE invites DROP COLUMN raw;
