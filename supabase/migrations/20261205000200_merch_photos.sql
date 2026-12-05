-- Several photos per product (shop carousel). photo_path stays as the first photo.
alter table merch_inventory add column if not exists photo_paths text[] not null default '{}';
update merch_inventory set photo_paths = array[photo_path] where photo_path is not null and cardinality(photo_paths) = 0;
