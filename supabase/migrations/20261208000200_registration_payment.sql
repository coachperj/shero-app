-- Registration is paid up front: the family uploads a payment screenshot with the form.
alter table public.registration_requests add column if not exists proof_path text, add column if not exists payment_reference text, add column if not exists payment_date date;
create policy "registration proof upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = 'registration');
