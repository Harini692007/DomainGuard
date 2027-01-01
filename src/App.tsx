/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { LandingPage } from './components/LandingPage';
import { IridescentHelix } from './components/IridescentHelix';
import { RoleSelectionPage } from './components/RoleSelectionPage';
import { RoleProfileForm } from './components/RoleProfileForm';
import { RoleDashboardPage } from './components/RoleDashboardPage';
import { AuthPage } from './components/AuthPage';
import { DashboardShell } from './components/DashboardShell';
import { SetPasswordPage } from './components/SetPasswordPage';
import { api } from './lib/api';
import { initGmailAuth } from './lib/gmailAuth';
import type {
  CompanyProfile,
  DeveloperProfile,
  PortalRole,
  SafeUser,
  ThemeMode,
} from './types/domainguard';

type AppView = 'landing' | 'auth' | 'roles' | 'role-form' | 'role-dashboard' | 'dashboard' | 'invite';

export default function App() {
  // Unified Sand / White / Green / Blue light theme replacing the earlier dark glass theme.
  const theme: ThemeMode = 'light';
  const toggleTheme = () => {};

  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite');
    } catch {
      return null;
    }
  });

  const [view, setView] = useState<AppView>(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite') ? 'invite' : 'landing';
    } catch {
      return 'landing';
    }
  });

  const [selectedRole, setSelectedRole] = useState<PortalRole>('developer');
  const [developerProfile, setDeveloperProfile] = useState<DeveloperProfile | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);

  const [user, setUser] = useState<SafeUser | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [prefillEmail, setPrefillEmail] = useState('');

  const innerHelixProgressRef = useRef(0.18);

  useEffect(() => {
    if (view === 'roles') innerHelixProgressRef.current = 0.08;
    else if (view === 'auth') innerHelixProgressRef.current = 0.28;
    else if (view === 'role-form' || view === 'invite') innerHelixProgressRef.current = 0.45;
    else if (view === 'role-dashboard') innerHelixProgressRef.current = 0.85;
    else if (view === 'dashboard') innerHelixProgressRef.current = 0.96;
  }, [view]);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    const unsubscribe = initGmailAuth();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (inviteToken) return;
    let active = true;
    void api
      .me()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        setView((prev) => (prev === 'landing' || prev === 'auth' ? 'dashboard' : prev));
      })
      .catch(() => {
        // Not signed in yet; remain on current view
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  const clearInviteParam = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history errors
    }
    setInviteToken(null);
  };

  const handleOpenAuthPage = (mode: 'login' | 'register' = 'login', emailToFill = '') => {
    if (user) {
      setView('dashboard');
      return;
    }
    setPrefillEmail(emailToFill);
    setAuthMode(mode);
    setView('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectRole = (role: PortalRole) => {
    setSelectedRole(role);
    setView('role-form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProfileSaved = (
    saved:
      | { role: 'developer'; profile: DeveloperProfile }
      | { role: 'company'; profile: CompanyProfile },
  ) => {
    if (saved.role === 'developer') setDeveloperProfile(saved.profile);
    if (saved.role === 'company') setCompanyProfile(saved.profile);
    setView('role-dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthenticated = (authedUser: SafeUser) => {
    setUser(authedUser);
    setView('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSignedOut = () => {
    setUser(null);
    setView('landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="relative min-h-screen bg-sand text-ink">
      {/* Persistent slow animated light green & blue background across all inner screens */}
      {view !== 'landing' && (
        <IridescentHelix theme={theme} scrollProgressRef={innerHelixProgressRef} />
      )}

      {view === 'landing' && (
        <LandingPage
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenAuth={(mode) => handleOpenAuthPage(mode)}
          onOpenPortal={() => setView('roles')}
        />
      )}

      {view === 'auth' && (
        <AuthPage
          initialMode={authMode}
          prefillEmail={prefillEmail}
          onBackHome={() => {
            setView('landing');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {view === 'invite' && inviteToken && (
        <SetPasswordPage
          token={inviteToken}
          theme={theme}
          onToggleTheme={toggleTheme}
          onComplete={(email) => {
            clearInviteParam();
            handleOpenAuthPage('login', email);
          }}
          onBackHome={() => {
            clearInviteParam();
            setView('landing');
          }}
        />
      )}

      {view === 'roles' && (
        <RoleSelectionPage
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelectRole={handleSelectRole}
          onBackToStart={() => setView('landing')}
          onOpenOtpConsole={() => handleOpenAuthPage('login')}
        />
      )}

      {view === 'role-form' && (
        <RoleProfileForm
          role={selectedRole}
          theme={theme}
          onToggleTheme={toggleTheme}
          initialDeveloper={developerProfile}
          initialCompany={companyProfile}
          onBack={() => setView('roles')}
          onSaved={(saved) => handleProfileSaved(saved)}
        />
      )}

      {view === 'role-dashboard' && (
        <RoleDashboardPage
          role={selectedRole}
          theme={theme}
          developerProfile={developerProfile}
          companyProfile={companyProfile}
          onToggleTheme={toggleTheme}
          onProfileUpdated={(saved) => {
            if (saved.role === 'developer') setDeveloperProfile(saved.profile);
            if (saved.role === 'company') setCompanyProfile(saved.profile);
          }}
          onSwitchRole={() => setView('roles')}
          onBackToStart={() => setView('landing')}
          onOpenOtpConsole={() => handleOpenAuthPage('login')}
        />
      )}

      {view === 'dashboard' && user && (
        <DashboardShell
          user={user}
          theme={theme}
          onToggleTheme={toggleTheme}
          onBackToLanding={() => setView('landing')}
          onOpenRolePortal={() => setView('roles')}
          onSignedOut={handleSignedOut}
        />
      )}
    </div>
  );
}
