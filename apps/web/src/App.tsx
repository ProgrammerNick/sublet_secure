import { NavLink, Route, Routes } from 'react-router-dom';
import { LandingPage } from './pages/LandingPage';
import { CreateSubletPage } from './pages/CreateSubletPage';
import { SubletDetailPage } from './pages/SubletDetailPage';
import { OnboardingReturn } from './pages/OnboardingReturn';

export function App() {
  return (
    <div className="app">
      <header className="app-header">
        <NavLink to="/" className="brand">
          <span className="brand-mark">SS</span>
          <span>SubletSecure</span>
        </NavLink>
        <nav>
          <NavLink to="/sublets/new">Create sublet</NavLink>
        </nav>
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/sublets/new" element={<CreateSubletPage />} />
          <Route path="/sublets/:id" element={<SubletDetailPage />} />
          <Route path="/onboarding/return" element={<OnboardingReturn />} />
        </Routes>
      </main>
      <footer className="app-footer">
        <span>SubletSecure · We hold the deposit, you hold the receipts.</span>
      </footer>
    </div>
  );
}
