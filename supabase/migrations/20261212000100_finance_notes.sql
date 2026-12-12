create policy "finance add notes" on student_notes for insert with check (has_role('finance') and target_type = 'student' and author = (auth.jwt() ->> 'email'));
