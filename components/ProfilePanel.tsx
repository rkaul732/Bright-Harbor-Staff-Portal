"use client";
import { useEffect, useState } from "react";

type Profile = { first_name: string; last_name: string; preferred_name: string; title: string; work_phone: string; tshirt_size: string; preferred_contact: string };
const empty: Profile = { first_name: "", last_name: "", preferred_name: "", title: "", work_phone: "", tshirt_size: "", preferred_contact: "" };
const fields: [keyof Profile, string][] = [["first_name", "First name"], ["last_name", "Last name"], ["preferred_name", "Preferred name / nickname"], ["title", "Title"], ["work_phone", "Work cell / desk number"]];

export function ProfilePanel({ email, onBack, onSaved }: { email: string; onBack: () => void; onSaved: (name: string) => void }) {
  const [profile, setProfile] = useState<Profile>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { fetch("/api/profile", { cache: "no-store" }).then(async response => { const data = await response.json() as { error?: string; profile?: Profile }; if (!response.ok) throw new Error(data.error); setProfile({ ...empty, ...data.profile }); }).catch(error => setMessage(error.message || "Could not load profile.")).finally(() => setLoading(false)); }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setMessage("");
    try {
      const response = await fetch("/api/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
      const data = await response.json() as { error?: string; profile?: Profile };
      if (!response.ok) throw new Error(data.error || "Could not save profile.");
      setProfile({ ...empty, ...data.profile }); onSaved([data.profile?.first_name, data.profile?.last_name].filter(Boolean).join(" ")); setMessage("Your profile was saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save profile."); }
    finally { setSaving(false); }
  }
  const sizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"];
  return <section className="profile-page"><button type="button" className="profile-back" onClick={onBack}>← Back to dashboard</button><div className="profile-heading"><span className="section-label">ACCOUNT</span><h1>My Profile</h1><p>Keep your contact and personal details current.</p></div><form className="profile-card" onSubmit={save}><div className="profile-card-heading"><div><h2>Personal information</h2><p>Updates are saved to your Bright Harbor staff directory profile.</p></div><span className="profile-id">{email}</span></div>{loading ? <p>Loading profile…</p> : <><div className="profile-fields">{fields.map(([key, label]) => <label key={key}>{label}<input value={profile[key]} maxLength={100} onChange={event => setProfile(current => ({ ...current, [key]: event.target.value }))} /></label>)}<label>T-shirt size<select value={profile.tshirt_size} onChange={event => setProfile(current => ({ ...current, tshirt_size: event.target.value }))}><option value="">Select a size</option>{profile.tshirt_size && !sizes.includes(profile.tshirt_size) && <option value={profile.tshirt_size}>{profile.tshirt_size}</option>}{sizes.map(size => <option key={size}>{size}</option>)}</select></label><label>Preferred method of contact<select value={profile.preferred_contact} onChange={event => setProfile(current => ({ ...current, preferred_contact: event.target.value }))}><option value="">Select a method</option><option value="email">Email</option><option value="phone">Phone</option></select></label></div>{message && <p role="status" className="profile-feedback">{message}</p>}<button type="submit" className="primary-button profile-save" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button></>}</form></section>;
}
