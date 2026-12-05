-- SHERO merch catalogue from the Canva order form (Dec 2026). Photos are served by the app at /merch/.
-- Perj's SWIRL "Black" group uses the SWIRL BLACK WHITE design, so the placeholder "Black White" group folds into it.
delete from merch_stock_moves where sku in (select sku from merch_inventory where product='DRIFIT' and variant='SWIRL' and color='Black White');
delete from merch_inventory where product='DRIFIT' and variant='SWIRL' and color='Black White';
update merch_inventory set color='Black White' where product='DRIFIT' and variant='SWIRL' and color='Black';
do $$
declare
  kids text[] := array['Kids XS','Kids S','Kids M','Kids L','Kids XL'];
  adult text[] := array['Adult XS','Adult S','Adult M','Adult L','Adult XL','Adult 2XL'];
  p record; s text; pre text; ph text[];
begin
  for p in select * from (values
    ('Oversized Tee','BASIC','Black',800,null::numeric,'tee-basic-black','tee'),('Oversized Tee','BASIC','White',800,null,'tee-basic-white','tee'),('Oversized Tee','BASIC','Oat',800,null,'tee-basic-oat','tee'),
    ('Oversized Tee','FLAG','Black',800,null,'tee-flag-black','tee'),('Oversized Tee','FLAG','White',800,null,'tee-flag-white','tee'),('Oversized Tee','FLAG','Oat',800,null,'tee-flag-oat','tee'),
    ('DRIFIT','SWIRL','Black White',800,100,'dri-swirl-black-white','dri'),('DRIFIT','SWIRL','Black Purple',800,100,'dri-swirl-black-purple','dri'),('DRIFIT','SWIRL','Purple',800,100,'dri-swirl-purple','dri'),('DRIFIT','SWIRL','White',800,100,'dri-swirl-white','dri'),
    ('DRIFIT','OMBRE','Black to White',800,100,'dri-ombre-black-to-white','dri'),('DRIFIT','OMBRE','White to Black',800,100,'dri-ombre-white-to-black','dri'),
    ('DRIFIT','PHI','Black',800,100,'dri-phi-black','dri'),('DRIFIT','PHI','White',800,100,'dri-phi-white','dri'),
    ('SHERO Hoodie',null,'Black',2500,null,'hoodie-black','jkt'),
    ('SHERO Jacket Ver 2','Quarter Zip','Black Purple White',2500,null,'jacket-v2-quarter-zip','jkt'),('SHERO Jacket Ver 2','Full Zip','Black Purple White',2500,null,'jacket-v2-full-zip','jkt'),
    ('Parent Jacket','With Collar','Black',2000,null,'parent-jacket-collar','jkt'),('Parent Jacket','No Collar','Black',2000,null,'parent-jacket-no-collar','jkt'),
    ('Athlete''s Jacket','With Hood','Black',2000,null,'athlete-jacket-hood','jkt')
  ) v(product,variant,color,price,pers,img,kind) loop
    ph := array['/merch/'||p.img||'-front.jpg','/merch/'||p.img||'-back.jpg'] ||
      case p.kind when 'tee' then array['/merch/size-chart-adult-tee.jpg','/merch/size-chart-kids-tee.jpg'] when 'dri' then array['/merch/size-chart-drifit.jpg'] else array[]::text[] end;
    pre := concat_ws('-', upper(left(regexp_replace(p.product,'[^A-Za-z0-9]','','g'),3)),
      nullif(upper(left(regexp_replace(coalesce(p.variant,''),'[^A-Za-z0-9]','','g'),6)),''),
      (select string_agg(left(w,1),'') from unnest(string_to_array(upper(p.color),' ')) w));
    foreach s in array (case when p.kind='jkt' then adult else kids||adult end) loop
      insert into merch_inventory (sku,product,variant,color,size,product_type,price_php,personalize_php,stock_added,low_stock,active,preorder,photo_path,photo_paths)
      select pre||'-'||upper(replace(s,' ','')), p.product, p.variant, p.color, s, 'Apparel', p.price, p.pers, 0, 2, true, true, ph[1], ph
      where not exists (select 1 from merch_inventory m where m.product=p.product and m.variant is not distinct from p.variant and m.color is not distinct from p.color and m.size=s)
      on conflict (sku) do nothing;
    end loop;
    update merch_inventory m set photo_path=ph[1], photo_paths=ph, personalize_php=coalesce(p.pers, m.personalize_php)
      where m.product=p.product and m.variant is not distinct from p.variant and m.color is not distinct from p.color;
  end loop;
end $$;
