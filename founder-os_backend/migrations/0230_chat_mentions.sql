-- 0228 — Chat @-mentions.
--
-- ChatMessage.mentions is a JSON array of auth_user ids tagged in the body
-- (same TEXT-column pattern as attachments). The body keeps the plain @Name
-- text; the id array is the source of truth so renames and duplicate display
-- names can never break a highlight or misfire a notification.
ALTER TABLE chat_message ADD COLUMN mentions TEXT;
