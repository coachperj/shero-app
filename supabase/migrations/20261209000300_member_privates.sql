create policy "member read own privates" on private_classes for select using (student_id in (select my_student_ids()));
