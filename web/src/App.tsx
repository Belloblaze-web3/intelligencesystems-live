import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout, ScrollToTop } from './components/Layout';
import { AuthGuard } from './components/ui';
import { Home, Catalog, ProgramDetail, Internships, Verify, StaticPage, NotFound } from './pages/Public';
import { PublicProfile } from './pages/PublicProfile';
import { Login, Register, ForgotPassword, ResetPassword, VerifyEmail, AcceptInvite } from './pages/Auth';
import { Dashboard, LessonViewer, QuizPlayer } from './pages/Learner';
import { Cohorts, CohortDetail, Credentials, Pricing, ProPage, RefundPage } from './pages/Monetization';
import { ForEmployers, EmployerHub, EmployerOrg } from './pages/Employer';
import { Store, SelarProductPage, Unlock } from './pages/Selar';
import { AdminSelar } from './pages/AdminSelar';
import { AdminLayout, AdminOverview, AdminPrograms } from './pages/Admin';
import { AdminProgramEditor } from './pages/AdminEditor';
import { AdminBilling, AdminPartners, AdminCohorts, AdminUsdtPayments } from './pages/AdminMonetization';
import {
  AdminApplications,
  AdminUsers,
  AdminBadges,
  AdminProjects,
  AdminOutbox,
  AdminAudit,
  AdminCertificates,
  AdminFeedback,
} from './pages/AdminTables';

const adminOnly = (page: React.ReactNode) => <AuthGuard minimum="admin">{page}</AuthGuard>;
export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="programs" element={<Catalog />} />
          <Route path="store" element={<Store />} />
          <Route path="store/:slug" element={<SelarProductPage />} />
          <Route path="unlock" element={<Unlock />} />
          <Route path="programs/:slug" element={<ProgramDetail />} />
          <Route path="programs/:slug/lessons/:lessonSlug" element={<LessonViewer />} />
          <Route path="internships" element={<Internships />} />
          <Route path="verify" element={<Verify />} />
          <Route path="verify/:serial" element={<Verify />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="credentials" element={<Credentials />} />
          <Route path="cohorts" element={<Cohorts />} />
          <Route path="cohorts/:slug" element={<CohortDetail />} />
          <Route path="refunds" element={<RefundPage />} />
          <Route path="for-employers" element={<ForEmployers />} />
          <Route
            path="employer"
            element={
              <AuthGuard>
                <EmployerHub />
              </AuthGuard>
            }
          />
          <Route
            path="employer/:slug"
            element={
              <AuthGuard>
                <EmployerOrg />
              </AuthGuard>
            }
          />
          <Route
            path="pro"
            element={
              <AuthGuard>
                <ProPage />
              </AuthGuard>
            }
          />
          <Route path="u/:handle" element={<PublicProfile />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="verify-email" element={<VerifyEmail />} />
          <Route path="accept-invite" element={<AcceptInvite />} />
          <Route
            path="dashboard"
            element={
              <AuthGuard>
                <Dashboard />
              </AuthGuard>
            }
          />
          <Route
            path="quiz/:id"
            element={
              <AuthGuard>
                <QuizPlayer />
              </AuthGuard>
            }
          />
          <Route path="terms" element={<StaticPage page="terms" />} />
          <Route path="privacy" element={<StaticPage page="privacy" />} />
          <Route path="accessibility" element={<StaticPage page="accessibility" />} />
          <Route path="policies" element={<StaticPage page="policies" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route
          path="admin"
          element={
            <AuthGuard minimum="staff">
              <AdminLayout />
            </AuthGuard>
          }
        >
          <Route index element={<AdminOverview />} />
          <Route path="programs" element={<AdminPrograms />} />
          <Route path="programs/:id" element={<AdminProgramEditor />} />
          <Route path="applications" element={adminOnly(<AdminApplications />)} />
          <Route path="users" element={adminOnly(<AdminUsers />)} />
          <Route path="badges" element={adminOnly(<AdminBadges />)} />
          <Route path="projects" element={adminOnly(<AdminProjects />)} />
          <Route path="outbox" element={adminOnly(<AdminOutbox />)} />
          <Route path="audit" element={adminOnly(<AdminAudit />)} />
          <Route path="certificates" element={adminOnly(<AdminCertificates />)} />
          <Route path="feedback" element={adminOnly(<AdminFeedback />)} />
          <Route path="billing" element={adminOnly(<AdminBilling />)} />
          <Route path="usdt-payments" element={adminOnly(<AdminUsdtPayments />)} />
          <Route path="partners" element={adminOnly(<AdminPartners />)} />
          <Route path="cohorts" element={adminOnly(<AdminCohorts />)} />
          <Route path="selar" element={adminOnly(<AdminSelar />)} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
