import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout, ScrollToTop } from './components/Layout';
import { AuthGuard } from './components/ui';
import { Home, Catalog, ProgramDetail, Internships, Verify, StaticPage, NotFound } from './pages/Public';
import { PublicProfile } from './pages/PublicProfile';
import { Login, Register, ForgotPassword, ResetPassword, VerifyEmail, AcceptInvite } from './pages/Auth';
import { Dashboard, LessonViewer, QuizPlayer } from './pages/Learner';
import { AdminLayout, AdminOverview, AdminPrograms } from './pages/Admin';
import { AdminProgramEditor } from './pages/AdminEditor';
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
          <Route path="programs/:slug" element={<ProgramDetail />} />
          <Route path="programs/:slug/lessons/:lessonSlug" element={<LessonViewer />} />
          <Route path="internships" element={<Internships />} />
          <Route path="verify" element={<Verify />} />
          <Route path="verify/:serial" element={<Verify />} />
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
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
