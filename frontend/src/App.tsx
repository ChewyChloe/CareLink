import React from 'react';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { PartnerInvitePage } from './pages/PartnerInvitePage';
import { PartnersPage } from './pages/PartnersPage';
import { InvitationsPage } from './pages/InvitationsPage';
import { LineGroupPage } from './pages/LineGroupPage';
import { ArrangementsPage } from './pages/ArrangementsPage';
import { RatePlanPage } from './pages/RatePlanPage';
import { HolidaysPage } from './pages/HolidaysPage';
import { NoticesPage } from './pages/NoticesPage';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { Navigation } from './components/Navigation';
import { Button, ToastProvider } from './components/ui';
import { ConnectionBar } from './components/ConnectionBar';
import { ChildrenPage } from './pages/ChildrenPage';
import { NewEntryPage } from './pages/NewEntryPage';
import { ReportsPage } from './pages/ReportsPage';
import { TimelinePage } from './pages/TimelinePage';
import { CalendarPage } from './pages/CalendarPage';
import { BillingPage } from './pages/BillingPage';
import { DevelopmentPage } from './pages/DevelopmentPage';
import { FoodsPage } from './pages/FoodsPage';
import { MedicationPage } from './pages/MedicationPage';
import { VisitPackPage } from './pages/VisitPackPage';
import { LedgerPage } from './pages/LedgerPage';
import { HandoffPage } from './pages/HandoffPage';
import { PaperworkPage } from './pages/PaperworkPage';
import { LegalPage } from './pages/LegalPage';
import { MyDataPage } from './pages/MyDataPage';
import { AgreementScreen } from './features/privacy/AgreementScreen';

const LEGAL_PATHS = ['/privacy', '/terms'];

export const AppRoutes: React.FC = () => {
  const { loading, liffStatus, user, login, error } = useAuth();

  // The privacy notice and terms can be read by anyone, signed in or not.
  if (!user && LEGAL_PATHS.includes(window.location.pathname)) {
    return <BrowserRouter><LegalPage kind={window.location.pathname === '/terms' ? 'terms' : 'privacy'} /></BrowserRouter>;
  }

  // BrowserRouter itself and Navigate must not alter the LIFF callback URL.
  if (!liffStatus) {
    return <Splash><p role="status">正在連線 LINE…</p></Splash>;
  }
  // Outside the LINE app LIFF is not used, which is not an error: people log in with LINE Login.
  if (!liffStatus.isReady && liffStatus.error) {
    return <Splash><p role="alert" className="text-accent">LINE 初始化失敗：{liffStatus.error}</p><p>請關閉此頁後，從 LINE 重新開啟 CareLink</p></Splash>;
  }
  if (loading) {
    return <Splash><p role="status">正在確認登入狀態…</p></Splash>;
  }

  const preview = new URLSearchParams(window.location.search).get('preview') === 'true' || new URLSearchParams(window.location.search).get('demo') === 'true';
  if (!user && !preview && !['/accept-invite', '/partner-invite'].includes(window.location.pathname)) {
    return (
      <Splash>
        <p role="alert">{error || '請以 LINE 帳號登入，查看寶寶今天的紀錄'}</p>
        <Button size="lg" block onClick={login} className="mt-3">以 LINE 登入</Button>
        <p className="mt-2 text-[14px] flex gap-4"><a href="/privacy" className="text-accent font-heavy">隱私權政策</a><a href="/terms" className="text-accent font-heavy">服務條款</a></p>
      </Splash>
    );
  }
  if (user?.needsAgreement) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/privacy" element={<LegalPage kind="privacy" />} />
          <Route path="/terms" element={<LegalPage kind="terms" />} />
          <Route path="*" element={<AgreementScreen />} />
        </Routes>
      </BrowserRouter>
    );
  }
  return (
    <BrowserRouter>
      <ConnectionBar />
      <div className="min-h-screen bg-surface md:pl-24">
        <Navigation />
        {preview && !user && <p role="status" className="sticky top-0 z-[35] bg-well text-ink-2 border-b border-rule text-[14px] text-center py-1.5">展示模式，以下都是合成資料</p>}
        <Routes>
          <Route path="/accept-invite" element={<AcceptInvitePage />} />
          <Route path="/partner-invite" element={<PartnerInvitePage />} />
          <Route path="/partners" element={<PartnersPage />} />
          <Route path="/invitations" element={<InvitationsPage />} />
          <Route path="/line-group" element={<LineGroupPage />} />
          <Route path="/holidays" element={<HolidaysPage />} />
          <Route path="/notices" element={<NoticesPage />} />
          <Route path="/arrangements" element={<ArrangementsPage />} />
          <Route path="/children" element={<ChildrenPage />} />
          <Route path="/entry" element={<NewEntryPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/timeline" element={<TimelinePage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/billing" element={<BillingPage />} />
          <Route path="/billing/plan" element={<RatePlanPage />} />
          <Route path="/contract" element={<Navigate to="/billing/plan" replace />} />
          <Route path="/contracts" element={<Navigate to="/billing/plan" replace />} />
          <Route path="/development" element={<DevelopmentPage />} />
          <Route path="/foods" element={<FoodsPage />} />
          <Route path="/medication" element={<MedicationPage />} />
          <Route path="/visit-pack" element={<VisitPackPage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="/handoff" element={<HandoffPage />} />
          <Route path="/paperwork" element={<PaperworkPage />} />
          <Route path="/privacy" element={<LegalPage kind="privacy" />} />
          <Route path="/terms" element={<LegalPage kind="terms" />} />
          <Route path="/my-data" element={<MyDataPage />} />
          <Route path="/settings" element={<ChildrenPage />} />
          <Route path="*" element={<Navigate to="/children" replace />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
};

/** Plain title page for start-up, sign-in and fatal states: the name, a rule, then what is happening. */
const Splash: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <main className="min-h-screen bg-paper flex items-center justify-center px-8">
    <div className="w-full max-w-xs flex flex-col gap-2 text-[16px] leading-7 text-ink-2">
      <p className="text-[26px] leading-9 text-ink">CareLink</p>
      <p className="text-[15px] text-ink-3 pb-4 mb-2 border-b border-rule">托育聯絡簿</p>
      {children}
    </div>
  </main>
);

export const App: React.FC = () => (
  <AuthProvider>
    <ToastProvider>
      <AppRoutes />
    </ToastProvider>
  </AuthProvider>
);
