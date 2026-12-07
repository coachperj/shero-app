import { supabase } from './supabase';
import { useLoad } from './useQuery';

export type CoachL = { id: string; name: string; color: string | null; email: string | null; active: boolean;
  pay_basis: string | null; rate_per_session_php: number | null; monthly_rate_php: number | null;
  first_hour_rate_php: number | null; next_hour_rate_php: number | null; private_rate_php: number | null };
export type StudentL = { id: string; name: string; belt: string | null; guardian_emails: string[]; student_emails: string[]; active: boolean };
export type SlotL = { id: string; day_of_week: number; class_name: string; start_time: string; end_time: string;
  head_coach_id: string | null; assistant_coach_ids: string[]; active: boolean };
export type PackageL = { id: string; name: string; price_php: number };

export const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Names behind the ids, shared by every Admin screen and cached on the device.
export function useLookups() {
  return useLoad('lookups', async () => {
    const [c, s, k, p] = await Promise.all([
      supabase.from('coaches').select('id,name,color,email,active,pay_basis,rate_per_session_php,monthly_rate_php,first_hour_rate_php,next_hour_rate_php,private_rate_php').order('name'),
      supabase.from('students').select('id,name,belt,guardian_emails,student_emails,active').is('merged_into', null).order('name'),
      supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids,active').order('day_of_week').order('start_time'),
      supabase.from('packages').select('id,name,price_php').eq('active', true).order('name'),
    ]);
    return { coaches: (c.data ?? []) as CoachL[], students: (s.data ?? []) as StudentL[], slots: (k.data ?? []) as SlotL[], packages: (p.data ?? []) as PackageL[] };
  });
}
export type Lookups = NonNullable<ReturnType<typeof useLookups>['data']>;

export const slotLabel = (s?: SlotL) => s ? `${DAY[s.day_of_week]} ${s.start_time.slice(0, 5)} · ${s.class_name}` : '';
