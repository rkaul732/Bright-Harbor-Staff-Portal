export const directoryFields = [
  ["first_name", "First Name"], ["last_name", "Last Name"], ["date_of_birth", "Date of Birth"],
  ["main_program", "Main Program"], ["additional_programs", "Additional Programs"],
  ["status", "Status"], ["hire_date", "Hire Date"], ["rehire_date", "Rehire Date"],
  ["work_email", "Work Email"], ["personal_email", "Personal Email"],
  ["personal_phone", "Personal Phone Number"], ["phone_number", "Phone Number"],
  ["emergency_contact", "Emergency Contact"], ["tshirt_size", "Preferred Unisex T-Shirt Size"],
] as const;
export type DirectoryRecord = Record<string, string> & { work_email: string };
export type DirectoryCategory = { key: string; label: string };
export const headerKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases: Record<string, string> = {
  email: "work_email", workemailaddress: "work_email", personalphonenumber: "personal_phone",
  phonenumber: "phone_number", mobilephone: "personal_phone", cellphone: "personal_phone",
  preferredunisextshirtsize: "tshirt_size", tshirtsize: "tshirt_size", shirtsize: "tshirt_size",
  dateofhire: "hire_date", dateofrehire: "rehire_date", dob: "date_of_birth",
};
export function resolveHeader(header: string, categories: DirectoryCategory[]) {
  const normalized = headerKey(header);
  return directoryFields.find(([, label]) => headerKey(label) === normalized)?.[0]
    ?? aliases[normalized]
    ?? categories.find(c => headerKey(c.label) === normalized || headerKey(c.key) === normalized)?.key;
}
export function normalizeDate(value: string) {
  if (!value) return "";
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return validDate(trimmed) ? trimmed : "";
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
    const [m, d, y] = trimmed.split("/").map(Number);
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return validDate(iso) ? iso : "";
  }
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Number(trimmed) * 86400000);
    return date.toISOString().slice(0, 10);
  }
  return "";
}
function validDate(iso: string) { const date = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === iso; }
export function tenure(record: DirectoryRecord, today = new Date()) {
  const start = record.rehire_date || record.hire_date;
  if (!start) return "—";
  const from = new Date(`${start}T00:00:00`);
  if (Number.isNaN(from.valueOf()) || from > today) return "—";
  let years = today.getFullYear() - from.getFullYear();
  let months = today.getMonth() - from.getMonth();
  if (today.getDate() < from.getDate()) months--;
  if (months < 0) { years--; months += 12; }
  return `${years} yr${years === 1 ? "" : "s"}, ${months} mo${months === 1 ? "" : "s"}`;
}
export function cleanRecord(input: Record<string, unknown>, categories: DirectoryCategory[]): DirectoryRecord {
  const allowed = new Set<string>([...directoryFields.map(([key]) => key), ...categories.map(c => c.key)]);
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (allowed.has(key) && typeof value === "string") result[key] = value.trim().slice(0, 500);
  }
  result.work_email = (result.work_email ?? "").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.work_email)) throw new Error("Every row needs a valid work email.");
  for (const key of ["date_of_birth", "hire_date", "rehire_date"]) {
    if (result[key]) { const date = normalizeDate(result[key]); if (!date) throw new Error(`Invalid ${key.replaceAll("_", " ")} for ${result.work_email}.`); result[key] = date; }
  }
  return result as DirectoryRecord;
}
