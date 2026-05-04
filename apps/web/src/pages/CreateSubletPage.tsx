import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveCompliance, centsToDollars, totalChargeCents } from '@subletsecure/shared';
import { api } from '../lib/api';

interface CreateBody {
  listerId: string;
  title: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  monthlyRentCents: number;
  depositCents: number;
  startDate: string;
  endDate: string;
}

export function CreateSubletPage() {
  const nav = useNavigate();
  const [form, setForm] = useState({
    title: '',
    addressLine1: '',
    city: '',
    state: 'MA',
    postalCode: '',
    monthlyRent: '1200',
    deposit: '1200',
    startDate: '',
    endDate: '',
    listerId: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Live compliance preview — same function the server uses, so what the
  // user sees is what they get.
  const preview = useMemo(() => {
    const depositCents = Math.round(Number(form.deposit) * 100) || 0;
    const c = resolveCompliance(form.state, depositCents);
    return { ...c, total: totalChargeCents(depositCents, c.feeCents), depositCents };
  }, [form.state, form.deposit]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const body: CreateBody = {
        listerId: form.listerId,
        title: form.title,
        addressLine1: form.addressLine1,
        city: form.city,
        state: form.state,
        postalCode: form.postalCode,
        monthlyRentCents: Math.round(Number(form.monthlyRent) * 100),
        depositCents: Math.round(Number(form.deposit) * 100),
        startDate: new Date(form.startDate).toISOString(),
        endDate: new Date(form.endDate).toISOString(),
      };
      const { sublet } = await api<{ sublet: { id: string } }>('sublets', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      nav(`/sublets/${sublet.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={handleSubmit}>
      <h2>Create a sublet</h2>
      <p className="muted">Fill this out as the lister. The subletter funds it next.</p>

      <Field label="Lister user ID (uuid)">
        <input
          required
          value={form.listerId}
          onChange={(e) => setForm({ ...form, listerId: e.target.value })}
          placeholder="paste a users.id from your DB"
        />
      </Field>
      <Field label="Listing title">
        <input
          required
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
      </Field>
      <div className="row">
        <Field label="Street address">
          <input
            required
            value={form.addressLine1}
            onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
          />
        </Field>
        <Field label="City">
          <input
            required
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
          />
        </Field>
      </div>
      <div className="row">
        <Field label="State">
          <select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
            <option value="MA">MA</option>
            <option value="MI">MI</option>
            <option value="NY">NY</option>
            <option value="CA">CA</option>
            <option value="IL">IL</option>
            <option value="TX">TX</option>
          </select>
        </Field>
        <Field label="ZIP">
          <input
            required
            value={form.postalCode}
            onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
          />
        </Field>
      </div>
      <div className="row">
        <Field label="Monthly rent ($)">
          <input
            required
            type="number"
            min="0"
            step="0.01"
            value={form.monthlyRent}
            onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })}
          />
        </Field>
        <Field label="Security deposit ($)">
          <input
            required
            type="number"
            min="0"
            step="0.01"
            value={form.deposit}
            onChange={(e) => setForm({ ...form, deposit: e.target.value })}
          />
        </Field>
      </div>
      <div className="row">
        <Field label="Start date">
          <input
            required
            type="date"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
          />
        </Field>
        <Field label="End date">
          <input
            required
            type="date"
            value={form.endDate}
            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
          />
        </Field>
      </div>

      <aside className="compliance-card">
        <h4>Compliance preview · {form.state}</h4>
        <p>{preview.disclosure}</p>
        <dl>
          <dt>Deposit</dt>
          <dd>{centsToDollars(preview.depositCents)}</dd>
          <dt>SubletSecure fee</dt>
          <dd>{centsToDollars(preview.feeCents)}</dd>
          <dt>Subletter pays</dt>
          <dd>
            <strong>{centsToDollars(preview.total)}</strong>
          </dd>
        </dl>
        <small>{preview.citation}</small>
      </aside>

      {error && <div className="error">{error}</div>}
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Creating…' : 'Create sublet (DRAFT)'}
      </button>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
