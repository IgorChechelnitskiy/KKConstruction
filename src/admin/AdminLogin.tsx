import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrandMark } from '../components/BrandMark';

function AdminLogin() {
  const [validated, setValidated] = useState(false);

  return (
    <main className="wrap section admin-login">
      <div className="admin-login-card">
        <BrandMark />
        <h1>Admin-Anmeldung</h1>
        <form className="form-card" onInput={() => setValidated(false)} onSubmit={event => {
          event.preventDefault();
          setValidated(true);
        }}>
          <fieldset>
            <legend className="sr-only">Anmeldedaten</legend>
            <label>
              E-Mail-Adresse
              <input type="email" autoComplete="username" placeholder="name@beispiel.de" required />
            </label>
            <label>
              Passwort
              <input type="password" autoComplete="current-password" required />
            </label>
          </fieldset>
          <button className="button" type="submit">Eingaben prüfen</button>
        </form>
        <p className="form-note" role="status">
          {validated ? 'Eingaben gültig. Die Anmeldung ist noch nicht verfügbar.' : 'Vorschau der Anmeldung. Es werden keine Daten gesendet.'}
        </p>
        <a className="privacy-link" href="/">Zur Startseite</a>
      </div>
    </main>
  );
}

const root = document.getElementById('admin-login-root');
if (root) createRoot(root).render(<AdminLogin />);
