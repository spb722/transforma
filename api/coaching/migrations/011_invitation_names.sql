-- Who the trainer made the link for. Null on invitations made before this existed.
ALTER TABLE invitations ADD COLUMN client_name TEXT;
