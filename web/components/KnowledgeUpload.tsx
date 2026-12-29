"use client";

import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import type { IngestResponse } from "@/lib/types";
import { Button } from "./ui/Button";
import { AlertBanner } from "./ui/AlertBanner";

interface KnowledgeUploadProps {
  userId: string;
}

// Per-user RAG ingestion (P2 #9): upload a PDF; its text grounds this user's future lessons.
export function KnowledgeUpload({ userId }: KnowledgeUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState<IngestResponse | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (f: File) => api.ingestKnowledge(userId, f),
    onSuccess: (res) => {
      setDone(res);
      setValidationError(null);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    },
  });

  const clearSelection = () => {
    setFile(null);
    setDone(null);
    setValidationError(null);
    upload.reset();
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <section className="surface p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-text-strong">Your knowledge base</h2>
        <span className="rounded-md border border-white/10 bg-ink-900/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-text-muted">
          PDF · RAG
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-text-muted">
        Upload notes, papers, or docs. MindMorph indexes them and weaves relevant passages into
        new paths, lessons, and practice. Uploads are optional.
      </p>

      <form
        className="mt-4 flex flex-col gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!file) return;
          if (!file.name.toLowerCase().endsWith(".pdf")) {
            setValidationError("Only PDF files (.pdf) are supported.");
            return;
          }
          if (file.size === 0) {
            setValidationError("The selected file is empty.");
            return;
          }
          setValidationError(null);
          upload.mutate(file);
        }}
      >
        <label className="accent-ring flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-white/15 bg-ink-900/60 px-4 py-3 text-sm text-text-muted transition-colors hover:border-gold/40 hover:bg-ink-900/80">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (!picked) return;
              setDone(null);
              setValidationError(null);
              upload.reset();
              setFile(picked);
            }}
          />
          <span aria-hidden className="text-gold">📄</span>
          <span className="truncate text-text-strong">
            {file ? file.name : "Choose a PDF…"}
          </span>
        </label>
        <div className="flex items-center gap-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={upload.isPending}
            disabled={!file}
            className="flex-1"
          >
            {upload.isPending ? "Indexing…" : "Upload"}
          </Button>
          {file && !upload.isPending && (
            <Button type="button" variant="secondary" size="md" onClick={clearSelection}>
              Clear
            </Button>
          )}
        </div>
      </form>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {upload.isPending ? "Indexing…" : ""}
      </div>
      {done && (
        <AlertBanner tone="success" role="status" className="mt-3 text-xs">
          Indexed {done.chunks} passage{done.chunks === 1 ? "" : "s"} from {done.filename}. Available for future generation. Text PDFs only; scanned pages need OCR and are not indexed.
        </AlertBanner>
      )}
      {(validationError || upload.isError) && (
        <AlertBanner tone="error" className="mt-3 text-xs">
          {validationError ?? (upload.error instanceof Error ? upload.error.message : "Upload failed.")}
        </AlertBanner>
      )}
    </section>
  );
}
