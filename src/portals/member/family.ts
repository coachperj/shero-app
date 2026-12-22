import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';

export type Student = { id: string; name: string; belt: string | null; birth_date: string | null; guardian_emails: string[]; student_emails: string[];
  contact_name: string | null; contact_mobile: string | null; emergency_name: string | null; emergency_mobile: string | null; emergency_relation: string | null; photo_path?: string | null };
export type Roster = { student_id: string; slot_id: string; start_date: string; end_date: string | null };

// The signed-in family's students and their classes. Demo students (students.demo) are
// inactive so staff lists and daily emails skip them, but their family still sees them.
export function useFamily() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const q = useLoad('family:' + email, async () => {
    const s = await supabase.from('students').select('*').or('active.eq.true,demo.eq.true').order('name');
    if (s.error) throw s.error;
    // Staff can read every student, so keep only the ones linked to this email.
    const mine = (s.data ?? []).filter(x => [...(x.guardian_emails ?? []), ...(x.student_emails ?? [])].some((e: string) => e.toLowerCase() === email));
    const ids = mine.map(x => x.id);
    const r = ids.length ? await supabase.from('student_roster').select('student_id,slot_id,start_date,end_date').in('student_id', ids) : { data: [] };
    return { students: mine as Student[], roster: (r.data ?? []) as Roster[] };
  });
  return { ...q, email };
}
