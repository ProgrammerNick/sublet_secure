import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { centsToDollars, type SubletStatus } from '@subletsecure/shared';
import { api } from '../lib/api';
import { EvidenceVault } from '../components/EvidenceVault';
import { StatusPill } from '../components/StatusPill';

interface SubletRow {
  id: string;
  title: string;
  status: SubletStatus;
  state: string;
  city: string;
  depositCents: number;
  feeCents: number;
  monthlyRentCents: number;
  complianceModel: string;
  startDate: string;
  endDate: string;
  listerId: string;
  subletterId: string | null;
}

export function SubletDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['sublet', id],
    queryFn: () => api<{ sublet: SubletRow }>(`sublets/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <div>Loading…</div>;
  if (error || !data) return <div className="error">Failed to load sublet.</div>;

  const s = data.sublet;

  return (
    <div className="sublet-detail">
      <header>
        <div>
          <h2>{s.title}</h2>
          <p className="muted">
            {s.city}, {s.state} · {new Date(s.startDate).toLocaleDateString()} –{' '}
            {new Date(s.endDate).toLocaleDateString()}
          </p>
        </div>
        <StatusPill status={s.status} />
      </header>

      <section className="grid-2">
        <div className="panel">
          <h4>Money</h4>
          <dl>
            <dt>Monthly rent</dt>
            <dd>{centsToDollars(s.monthlyRentCents)}</dd>
            <dt>Security deposit</dt>
            <dd>{centsToDollars(s.depositCents)}</dd>
            <dt>Platform fee</dt>
            <dd>{centsToDollars(s.feeCents)}</dd>
            <dt>Compliance model</dt>
            <dd>{s.complianceModel}</dd>
          </dl>
        </div>

        <div className="panel">
          <h4>Lifecycle</h4>
          <ol className="lifecycle">
            <Step label="DRAFT" current={s.status} />
            <Step label="FUNDED" current={s.status} />
            <Step label="ACTIVE" current={s.status} />
            <Step label="PENDING_RELEASE" current={s.status} />
            <Step label="RELEASED" current={s.status} terminal />
          </ol>
        </div>
      </section>

      <section className="panel">
        <h4>Evidence Vault</h4>
        <EvidenceVault subletId={s.id} status={s.status} onChanged={() => refetch()} />
      </section>
    </div>
  );
}

const ORDER: SubletStatus[] = ['DRAFT', 'FUNDED', 'ACTIVE', 'PENDING_RELEASE', 'RELEASED'];

function Step({
  label,
  current,
  terminal,
}: {
  label: SubletStatus;
  current: SubletStatus;
  terminal?: boolean;
}) {
  const reached = ORDER.indexOf(current) >= ORDER.indexOf(label) && current !== 'DISPUTED';
  return (
    <li className={`step ${reached ? 'reached' : ''} ${terminal ? 'terminal' : ''}`}>
      <span className="dot" />
      <span>{label}</span>
    </li>
  );
}
