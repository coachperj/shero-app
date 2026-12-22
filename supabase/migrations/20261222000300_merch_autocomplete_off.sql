-- Perj (2026-12-22): no auto-complete of shipped orders. shop_autocomplete() and shipped_at stay, unused by any schedule.
select cron.unschedule('shero-shop-autocomplete');
