-- A lot's NDW is calculated from NWW and H2O %; the user can override it with a measured figure, and the flag says so.
ALTER TABLE lots ADD COLUMN ndw_overridden BOOLEAN NOT NULL DEFAULT false;
