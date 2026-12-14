import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './features/authentication/AuthContext.tsx';
import { UserDashboard } from './features/dashboard/UserDashboard.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { PublicInvitationPage } from './pages/PublicInvitationPage.tsx';
import { PublicTicketPage } from './pages/PublicTicketPage.tsx';

function AppRouter() {
  const { user, loading } = useAuth();
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (to: string) => {
    if (to !== pathname) {
      window.history.pushState({}, '', to);
      setPathname(to);
      window.scrollTo(0, 0);
    }
  };

  // Independent Public Invitation Route: /i/:slug
  if (pathname.startsWith('/i/')) {
    const slug = pathname.slice(3).split('/')[0] || '';
    return <PublicInvitationPage slug={slug} />;
  }

  // Independent Public Ticket Pass Route: /t/:code
  if (pathname.startsWith('/t/')) {
    const code = pathname.slice(3).split('/')[0] || '';
    return <PublicTicketPage code={code} />;
  }

  // Protected SaaS Workspace Route: /app or /admin
  if (pathname.startsWith('/app') || pathname.startsWith('/admin')) {
    if (loading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] text-sm text-neutral-500">
          A carregar INVITTA STUDIO...
        </div>
      );
    }
    if (!user) {
      return <LandingPage onEnterApp={() => navigate('/app')} onOpenPublicSlug={(s) => navigate(`/i/${s}`)} />;
    }
    return <UserDashboard onNavigateHome={() => navigate('/')} />;
  }

  // Default Landing Page
  return <LandingPage onEnterApp={() => navigate('/app')} onOpenPublicSlug={(s) => navigate(`/i/${s}`)} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
