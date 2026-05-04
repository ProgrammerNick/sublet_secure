import { Link } from 'react-router-dom';

export function LandingPage() {
  return (
    <div className="landing">
      <section className="hero">
        <h1>The 6% deposit tax ends here.</h1>
        <p className="hero-sub">
          SubletSecure is the neutral trust layer for student sublets. We hold
          the deposit so you don't have to wonder, and we never touch a cent.
        </p>
        <div className="cta-row">
          <Link to="/sublets/new" className="btn btn-primary">
            Create a secure sublet
          </Link>
          <a href="#how" className="btn btn-secondary">
            How it works
          </a>
        </div>
      </section>

      <section id="how" className="grid-3">
        <Card title="Evidence, not handshakes">
          Mandatory move-in & move-out videos are hashed, timestamped, and
          locked to the sublet. The deposit only moves once both parties &
          the camera agree.
        </Card>
        <Card title="Funds we never touch">
          Stripe Connect holds the deposit on the platform account, then
          transfers it to your lister at release time. We facilitate; we
          don't custody.
        </Card>
        <Card title="State law, automated">
          $25 flat fee in Massachusetts. $0 upfront in Michigan. Other states:
          1% capped at $50. Compare to a 6% incumbent — we beat them by 80%.
        </Card>
      </section>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className="card">
      <h3>{title}</h3>
      <p>{children}</p>
    </article>
  );
}
