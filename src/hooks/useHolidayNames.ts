import { useEffect, useState } from "react";
import { getPaidHolidayNamesFor } from "@/lib/supabase/pto";

/**
 * Company holidays already PAID for this employee (Holiday Calendar pay
 * settings; never for technicians), last year through next, date → name —
 * for the PTO forms' day count, since PTO can't be filed for a holiday
 * that's paid anyway. An unpaid holiday (No Work, No Pay) isn't in it: it
 * counts as a normal leave day. Empty until loaded (the save itself
 * re-checks).
 */
export function useHolidayNames(profileId: string | null | undefined): Map<string, string> {
  const [holidays, setHolidays] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    const y = new Date().getFullYear();
    getPaidHolidayNamesFor(profileId, `${y - 1}-01-01`, `${y + 1}-12-31`)
      .then((m) => { if (!cancelled) setHolidays(m); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [profileId]);
  return holidays;
}
