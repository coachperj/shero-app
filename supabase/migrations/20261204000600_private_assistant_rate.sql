-- Private classes: separate pay for assistant coaches (falls back to the head coach rate when blank).
alter table public.private_classes add column if not exists assistant_rate_php numeric;
