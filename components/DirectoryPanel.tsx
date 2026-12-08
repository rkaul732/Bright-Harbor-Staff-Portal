"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, UploadCloud } from "lucide-react";
import { cleanRecord, directoryFields, resolveHeader, tenure, type DirectoryCategory, type DirectoryRecord } from "@/lib/directory";
import { readSpreadsheet } from "@/lib/directory-spreadsheet";

async function request(action?: string, values: Record<string, unknown> = {}) {
  const response = await fetch("/api/directory", action ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...values }) } : { cache: "no-store" });
  const data = await response.json().catch(() => ({})) as any;
  if (!response.ok) throw new Error(data.error || "Directory request failed.");
  return data;
}
function Detail({ record, categories }: { record: DirectoryRecord; categories: DirectoryCategory[] }) {
  const fields: [string, string][] = [...directoryFields.map(([key, label]) => [key, label] as [string, string]), ["tenure", "Tenure"], ...categories.map(c => [c.key, c.label] as [string, string])];
  return <div className="directory-detail"><h3>{[record.first_name, record.last_name].filter(Boolean).join(" ") || record.work_email}</h3><div className="directory-fields">{fields.map(([key, label]) => <div key={key}><small>{label}</small><strong>{key === "tenure" ? tenure(record) : record[key] || "—"}</strong></div>)}</div></div>;
}
export function DirectoryPanel({ admin, email }: { admin: boolean; email: string }) {
  const [records, setRecords] = useState<DirectoryRecord[]>([]);
  const [own, setOwn] = useState<DirectoryRecord | null>(null);
  const [categories, setCategories] = useState<DirectoryCategory[]>([]);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [sheet, setSheet] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const data = await request();
    setCategories(data.categories || []);
    if (admin) setRecords(data.records || []);
    else setOwn(data.record || null);
  }, [admin]);
  useEffect(() => { load().catch(e => setError(e.message)); }, [load]);
  const fields = useMemo(() => [...directoryFields.map(([key, label]) => ({ key, label })), ...categories], [categories]);
  const filtered = records.filter(r => [r.first_name, r.last_name, r.work_email, r.main_program, r.status].join(" ").toLowerCase().includes(query.toLowerCase()));
  const active = records.find(r => r.work_email === selected) || filtered[0];
  async function choose(file: File) {
    setError(""); setNotice("");
    try {
      const parsed = await readSpreadsheet(file);
      setSheet(parsed);
      setMapping(parsed.headers.map(header => resolveHeader(header, categories) || ""));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not read spreadsheet."); }
  }
  async function save() {
    if (!sheet) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!mapping.includes("work_email")) throw new Error("Match a spreadsheet column to Work Email.");
      const rows = sheet.rows.map((cells, index) => {
        const input: Record<string, string> = {};
        mapping.forEach((key, i) => { if (key && cells[i]?.trim()) input[key] = cells[i].trim(); });
        try { return cleanRecord(input, categories); }
        catch (e) { throw new Error(`Row ${index + 2}: ${e instanceof Error ? e.message : "Invalid data."}`); }
      });
      const data = await request("import", { records: rows });
      setNotice(`${data.saved} staff profiles saved. Matching work emails link to staff accounts.`);
      setSheet(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Import failed."); }
    finally { setBusy(false); }
  }
  async function addCategory() {
    setBusy(true); setError("");
    try { const data = await request("category", { label: newCategory }); setCategories(current => [...current, data]); setNewCategory(""); setNotice("Category added. Add a column with this name to your spreadsheet."); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not add category."); }
    finally { setBusy(false); }
  }
  if (!admin) return <section className="directory-panel profile-panel"><div className="section-heading"><div><span className="section-label">STAFF PROFILE</span><h2>My Profile</h2></div></div>{error && <div className="form-error">{error}</div>}{own ? <Detail record={own} categories={categories} /> : <p className="empty-state">Your directory profile has not been uploaded yet. Contact your portal administrator if you need to update your information.</p>}</section>;
  return <div className="directory-panel">
    <div className="directory-intro"><div><h3>Staff Directory</h3><p>Upload a CSV or Excel (.xlsx) spreadsheet. Work email connects each record to its staff account. Existing profiles are updated when the same work email is uploaded again.</p></div><span>{records.length} PROFILES</span></div>
    {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="form-success" role="status">{notice}</div>}
    <div className="directory-tools"><label className="upload-button"><UploadCloud size={18} /> Choose spreadsheet<input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e => { const file = e.target.files?.[0]; if (file) choose(file); e.currentTarget.value = ""; }} /></label><div className="directory-category"><input aria-label="New category name" placeholder="New category name" value={newCategory} onChange={e => setNewCategory(e.target.value)} /><button className="secondary-button" disabled={busy || !newCategory.trim()} onClick={addCategory}>Add category</button></div></div>
    {sheet && <div className="directory-preview"><h4>Match spreadsheet columns</h4><p>{sheet.rows.length} staff rows found. Review the column matches, then import.</p><div className="directory-mapping">{sheet.headers.map((header, i) => <label key={i}>{header || `Column ${i + 1}`}<select value={mapping[i]} onChange={e => setMapping(current => current.map((value, n) => n === i ? e.target.value : value))}><option value="">Skip column</option>{fields.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}</select></label>)}</div><button className="primary-button" disabled={busy} onClick={save}>{busy ? "Importing…" : `Import ${sheet.rows.length} profiles`}<ArrowUpRight size={17} /></button><button className="subtle-link" onClick={() => setSheet(null)}>Cancel</button></div>}
    <div className="directory-browser"><div className="directory-list"><input aria-label="Search directory" placeholder="Search name, email, program, or status" value={query} onChange={e => setQuery(e.target.value)} />{filtered.length ? filtered.map(record => <button key={record.work_email} className={active?.work_email === record.work_email ? "selected" : ""} onClick={() => setSelected(record.work_email)}><strong>{[record.first_name, record.last_name].filter(Boolean).join(" ") || record.work_email}</strong><small>{record.main_program || record.work_email}</small></button>) : <p className="empty-state">No profiles found.</p>}</div>{active && <Detail record={active} categories={categories} />}</div>
  </div>;
}
