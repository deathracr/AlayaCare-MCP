export function todayISO(): string {
  return new Date().toISOString().split("T")[0];
}

export function offsetDays(date: string, days: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

export function durationHours(start: string, end: string): number {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Math.round((ms / 3_600_000) * 100) / 100;
}

export function weekBounds(referenceDate?: string): {
  start_date: string;
  end_date: string;
} {
  const ref = referenceDate ? new Date(referenceDate) : new Date();
  const day = ref.getDay();
  const monday = new Date(ref);
  monday.setDate(ref.getDate() - ((day + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start_date: monday.toISOString().split("T")[0],
    end_date: sunday.toISOString().split("T")[0],
  };
}
