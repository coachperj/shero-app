-- Demo students: inactive (hidden from staff lists and daily jobs) but shown to the linked family login.
alter table students add column if not exists demo boolean not null default false;
