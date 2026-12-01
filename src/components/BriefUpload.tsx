"use client";
import { useState } from "react";
import { UPLOAD_CHUNK_BYTES, uploadRef } from "@/lib/upload-rules";
export function BriefUpload({ eventId, value, onChange }: { eventId: string; value?: string; onChange: (value: string) => void }) {
  const [status, setStatus] = useState("");
  async function upload(file: File) {
    try {
      setStatus("Uploading...");
      const start = await fetch("/api/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "presentation", eventId, name: file.name, size: file.size }) });
      const data = await start.json();
      if (!start.ok) throw new Error(data.error);
      const ref = uploadRef(data.id);
      for (let offset = 0, part = 0; offset < file.size; offset += UPLOAD_CHUNK_BYTES, part++) {
        const result = await fetch(`${ref}?part=${part}`, { method: "PUT", body: file.slice(offset, offset + UPLOAD_CHUNK_BYTES) });
        if (!result.ok) { const error = await result.json(); throw new Error(error.error); }
      }
      onChange(ref); setStatus("Uploaded. Save configuration to publish.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Upload failed."); }
  }
  return <div className="space-y-2 text-sm"><label className="block font-medium">Challenge brief (PDF or presentation, up to 25 MB)<input type="file" accept=".pdf,.ppt,.pptx,.odp,.key" className="mt-2 block w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); e.target.value = ""; }} /></label>{value && <button type="button" className="text-brand-deep underline" onClick={() => onChange("")}>Remove brief</button>}<p role="status">{status || (value ? "Brief attached. Save configuration to publish." : "")}</p></div>;
}
