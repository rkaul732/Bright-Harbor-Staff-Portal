"use client";

import { useEffect, useState } from "react";
import { Clock3, RefreshCw, Search } from "lucide-react";

type Event = { id: number; email: string; name: string; signedInAt: string; source: "portal" | "shared_latest_known" };
type Result = { events: Event[]; total: number; page: number; pageSize: number; error?: string };

const timestamp = new Intl.DateTimeFormat(undefined, {
  year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});

export function SignInActivity() {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (search) params.set("search", search);
    fetch(`/api/activity?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json() as Result;
        if (!response.ok) throw new Error(data.error || "Could not load sign-in activity.");
        return data;
      })
      .then(data => { setResult(data); setError(""); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load sign-in activity."); });
    return () => controller.abort();
  }, [page, search, refresh]);

  const total = result?.total ?? 0;
  const size = result?.pageSize ?? 50;
  return <section className="activity-panel" aria-labelledby="activity-heading">
    <div className="activity-head">
      <div><span className="section-label">SECURE AUDIT HISTORY</span><h3 id="activity-heading">Sign-in activity</h3><p>Successful Staff Portal sign-ins are recorded here with their date and time.</p></div>
      <button type="button" className="activity-refresh" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={16} /> Refresh</button>
    </div>
    <form className="activity-toolbar" onSubmit={event => { event.preventDefault(); setPage(0); setSearch(input.trim()); }}>
      <label htmlFor="activity-search">Search by work email</label>
      <div><input id="activity-search" type="search" value={input} onChange={event => setInput(event.target.value)} placeholder="name@brightharbor.org" maxLength={100} /><button type="submit" className="secondary-button"><Search size={16} /> Search</button></div>
    </form>
    <p className="activity-historical-note">Earlier records show only each person’s latest known sign-in from the shared Bright Harbor account system. A complete history before this log was added is unavailable.</p>
    {error && <div className="form-error" role="alert">{error}</div>}
    {!result && !error ? <p className="empty-state">Loading activity…</p> : <>
      <div className="activity-table-wrap"><table className="activity-table"><thead><tr><th scope="col">Staff member</th><th scope="col">Sign-in date and time</th><th scope="col">Record</th></tr></thead><tbody>
        {result?.events.map(event => <tr key={event.id}><td><strong>{event.name || "Name unavailable"}</strong><span>{event.email}</span></td><td><time dateTime={event.signedInAt}>{timestamp.format(new Date(event.signedInAt))}</time></td><td><span className={`activity-source ${event.source === "portal" ? "portal" : "historical"}`}>{event.source === "portal" ? "Staff Portal" : "Latest known shared sign-in"}</span></td></tr>)}
      </tbody></table>{result?.events.length === 0 && <p className="empty-state">No sign-ins match this search.</p>}</div>
      <div className="activity-pager"><span><Clock3 size={15} /> {total} {total === 1 ? "record" : "records"}</span><div><button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page + 1} of {Math.max(1, Math.ceil(total / size))}</span><button type="button" disabled={(page + 1) * size >= total} onClick={() => setPage(value => value + 1)}>Next</button></div></div>
    </>}
  </section>;
}
