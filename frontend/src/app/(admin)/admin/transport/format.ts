// Display helpers copied from the head of transportation's Today page (SCRUM-255) so that screen stays untouched;
// move both to one shared file when that page goes live.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "2026-10-22" -> "Thursday 22 October 2026", read as a plain calendar date (UTC) so the viewer's time zone
// cannot move it to the day before.
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${weekdayOf(isoDate)} ${day} ${MONTHS[month - 1]} ${year}`;
}

export function weekdayOf(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}
