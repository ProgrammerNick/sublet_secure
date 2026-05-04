// Mobile-first evidence capture component.
//
// Why this matters: the move-in / move-out videos are what *unlock* funds.
// We use <input capture="environment"> so iOS/Android open the back camera
// directly. Videos hash client-side with WebCrypto so the server can prove
// what was uploaded matches what the user recorded.

import { useRef, useState } from 'react';
import type { SubletStatus } from '@subletsecure/shared';
import { api } from '../lib/api';

type EvidenceKind = 'MOVE_IN' | 'MOVE_OUT';

interface EvidenceRow {
  id: string;
  kind: EvidenceKind;
  status: 'PENDING' | 'UPLOADED' | 'VERIFIED' | 'REJECTED';
  uploadedAt: string | null;
  durationSeconds: number | null;
  sizeBytes: number | null;
}

interface Props {
  subletId: string;
  status: SubletStatus;
  onChanged: () => void;
}

export function EvidenceVault({ subletId, status, onChanged }: Props) {
  const allowedKind: EvidenceKind | null =
    status === 'FUNDED' ? 'MOVE_IN' : status === 'ACTIVE' ? 'MOVE_OUT' : null;

  return (
    <div className="vault">
      <p className="muted">
        {allowedKind === 'MOVE_IN' &&
          'Record a move-in video to activate the sublet. Walk every room. Show all damage.'}
        {allowedKind === 'MOVE_OUT' &&
          'Record a move-out video to begin the release window. Same path as move-in.'}
        {allowedKind === null &&
          'Evidence uploads are gated to FUNDED (move-in) and ACTIVE (move-out) states.'}
      </p>
      {allowedKind && (
        <Capture subletId={subletId} kind={allowedKind} onUploaded={onChanged} />
      )}
      <EvidenceList subletId={subletId} />
    </div>
  );
}

function Capture({
  subletId,
  kind,
  onUploaded,
}: {
  subletId: string;
  kind: EvidenceKind;
  onUploaded: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    setProgress('Requesting upload URL…');

    // TODO: read uploaderId from session/auth context. For now, prompt.
    const uploaderId = window.prompt('Uploader user ID (uuid):') ?? '';

    const requested = await api<{
      evidence: { id: string };
      upload: { url: string; method: string; headers: Record<string, string> };
    }>('evidence/request-upload', {
      method: 'POST',
      body: JSON.stringify({
        subletId,
        uploaderId,
        kind,
        contentType: file.type || 'video/mp4',
        sizeBytes: file.size,
      }),
    });

    setProgress('Hashing video…');
    const sha256 = await sha256Hex(file);

    setProgress('Uploading…');
    const put = await fetch(requested.upload.url, {
      method: requested.upload.method,
      headers: requested.upload.headers,
      body: file,
    });
    if (!put.ok && requested.upload.url.includes('example.invalid')) {
      // Stub provider — pretend it succeeded so the rest of the flow works
      // in dev. Replace presigner before going live.
      console.warn('Stub presigner used; real provider not configured.');
    } else if (!put.ok) {
      throw new Error(`Upload failed: ${put.status}`);
    }

    setProgress('Confirming…');
    await api('evidence/confirm', {
      method: 'POST',
      body: JSON.stringify({ evidenceId: requested.evidence.id, sha256 }),
    });

    setProgress(null);
    onUploaded();
  }

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f).catch((err) => setError(err.message));
        }}
      />
      <button
        type="button"
        className="btn btn-primary btn-large"
        onClick={() => fileRef.current?.click()}
      >
        {kind === 'MOVE_IN' ? 'Record move-in video' : 'Record move-out video'}
      </button>
      {progress && <p className="muted">{progress}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function EvidenceList({ subletId }: { subletId: string }) {
  const [rows, setRows] = useState<EvidenceRow[] | null>(null);

  if (rows === null) {
    api<{ evidence: EvidenceRow[] }>(`evidence/sublet/${subletId}`)
      .then((r) => setRows(r.evidence))
      .catch(() => setRows([]));
    return <div className="muted">Loading evidence…</div>;
  }
  if (rows.length === 0) return <div className="muted">No evidence uploaded yet.</div>;

  return (
    <ul className="evidence-list">
      {rows.map((r) => (
        <li key={r.id}>
          <strong>{r.kind}</strong> · {r.status}{' '}
          {r.uploadedAt && <small>· {new Date(r.uploadedAt).toLocaleString()}</small>}
        </li>
      ))}
    </ul>
  );
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
