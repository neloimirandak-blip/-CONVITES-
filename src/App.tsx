import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './features/authentication/AuthContext.tsx';
import { UserDashboard } from './features/dashboard/UserDashboard.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { PublicInvitationPage } from './pages/PublicInvitationPage.tsx';
import { PublicTicketPage } from './pages/PublicTicketPage.tsx';

function AppRouter() {
  const { user, loading } = useAuth();
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    const onPop = () =>
      setLoc({ pathname: window.location.pathname, search: window.location.search });
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (to: string) => {
    const [nextPath, nextQuery] = to.split('?');
    const nextSearch = nextQuery ? `?${nextQuery}` : '';
    if (nextPath !== loc.pathname || nextSearch !== loc.search) {
      window.history.pushState({}, '', to);
      setLoc({ pathname: nextPath, search: nextSearch });
      window.scrollTo(0, 0);
    }
  };

  const enterApp = (tab?: string, planId?: string) => {
    const params = new URLSearchParams();
    if (tab) params.set('tab', tab);
    if (planId) params.set('plan', planId);
    const qs = params.toString();
    navigate(qs ? `/app?${qs}` : '/app');
  };

  // Independent Public Invitation Route: /i/:slug
  if (loc.pathname.startsWith('/i/')) {
    const slug = loc.pathname.slice(3).split('/')[0] || '';
    return <PublicInvitationPage slug={slug} />;
  }

  // Independent Public Ticket Pass Route: /t/:code
  if (loc.pathname.startsWith('/t/')) {
    const code = loc.pathname.slice(3).split('/')[0] || '';
    return <PublicTicketPage code={code} />;
  }

  // Protected SaaS Workspace Route: /app or /admin
  if (loc.pathname.startsWith('/app') || loc.pathname.startsWith('/admin')) {
    if (loading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] text-sm text-neutral-500">
          A carregar INVITTA STUDIO...
        </div>
      );
    }
    if (!user) {
      return <LandingPage onEnterApp={enterApp} onOpenPublicSlug={(s) => navigate(`/i/${s}`)} />;
    }
    const qs = new URLSearchParams(loc.search);
    const tabParam = qs.get('tab');
    const planParam = qs.get('plan') || undefined;
    return (
      <UserDashboard
        onNavigateHome={() => navigate('/')}
        initialSection={tabParam === 'billing' ? 'billing' : undefined}
        initialPlanId={planParam}
      />
    );
  }

  // Default Landing Page
  return <LandingPage onEnterApp={enterApp} onOpenPublicSlug={(s) => navigate(`/i/${s}`)} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
