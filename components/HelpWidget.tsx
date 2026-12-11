"use client";
import { useState } from "react";
import { MessageCircle, Minus, Send, X } from "lucide-react";

type Entry = { from: "assistant" | "user"; text: string };
export function HelpWidget({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [minimized, setMinimized] = useState(false);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([{ from: "assistant", text: "Hi! Ask me how to use the Staff Portal. I can guide you through tasks, but I cannot change accounts, profiles, or the site." }]);
  if (!open) return null;
  async function ask(event: React.FormEvent) {
    event.preventDefault(); const text = question.trim(); if (!text || busy) return;
    setQuestion(""); setEntries(current => [...current, { from: "user", text }]); setBusy(true);
    try { const response = await fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: text }) }); const data = await response.json() as { answer?: string; error?: string }; setEntries(current => [...current, { from: "assistant", text: data.answer || data.error || "Help is unavailable right now." }]); }
    catch { setEntries(current => [...current, { from: "assistant", text: "Help is unavailable right now. Please contact Rebecca Kaul." }]); }
    finally { setBusy(false); }
  }
  return <aside className={`help-widget ${minimized ? "minimized" : ""}`} aria-label="Portal help chat"><div className="help-widget-top"><div><MessageCircle size={19} /><strong>Portal Help</strong></div><div><button type="button" onClick={() => setMinimized(value => !value)} aria-label={minimized ? "Expand help" : "Minimize help"}><Minus size={18} /></button><button type="button" onClick={onClose} aria-label="Close help"><X size={18} /></button></div></div>{!minimized && <><div className="help-messages" role="log" aria-live="polite">{entries.map((entry, index) => <p key={index} className={entry.from}>{entry.text}</p>)}{busy && <p className="assistant">Thinking…</p>}</div><form onSubmit={ask} className="help-compose"><input aria-label="Ask a question about the portal" placeholder="Ask how to use the portal…" value={question} maxLength={1000} onChange={event => setQuestion(event.target.value)} /><button type="submit" disabled={busy || !question.trim()} aria-label="Send question"><Send size={18} /></button></form></>}</aside>;
}
