import type { SubletStatus } from '@subletsecure/shared';

const COLORS: Record<SubletStatus, string> = {
  DRAFT: '#6b7280',
  FUNDED: '#0ea5e9',
  ACTIVE: '#10b981',
  PENDING_RELEASE: '#f59e0b',
  RELEASED: '#059669',
  DISPUTED: '#ef4444',
};

export function StatusPill({ status }: { status: SubletStatus }) {
  return (
    <span className="pill" style={{ background: COLORS[status], color: 'white' }}>
      {status}
    </span>
  );
}
