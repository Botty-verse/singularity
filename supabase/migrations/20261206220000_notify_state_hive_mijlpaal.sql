-- Hive-brede browser-push: onthoud de hoogste generatie-mijlpaal waarvoor al een
-- push is verstuurd, zodat dezelfde mijlpaal niet dubbel gemeld wordt.
-- Default 0, nullable-vrij; raakt bestaande notify_state-rijen niet.
alter table public.notify_state add column if not exists last_hive_mijlpaal int not null default 0;
