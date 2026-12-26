import { useEffect } from 'react'
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './auth/RequireAuth'
import { AdminGuard } from './admin/AdminGuard'
import { Footer } from './components/Footer'
import { MotionPage } from './components/MotionPage'
import { Navbar } from './components/Navbar'
import {
  ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage,
} from './pages/AuthPages'
import { AboutPage } from './pages/AboutPage'
import { CalculatorPage } from './pages/CalculatorPage'
import { ContactPage } from './pages/ContactPage'
import { FaqPage } from './pages/FaqPage'
import { HomePage } from './pages/HomePage'
import { HowItWorksPage } from './pages/HowItWorksPage'
import { LegalPage } from './pages/LegalPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { OpportunityDetailsPage, OpportunitiesPage } from './pages/OpportunitiesPage'
import { ReferralPage } from './pages/ReferralPage'
import { DashboardPage } from './pages/DashboardPage'
import { AdminDashboardPage, AdminLoginPage } from './pages/AdminPages'
import './App.css'
import './Account.css'
import './Admin.css'

const routeTitles: Record<string, string> = {
  '/': 'Invest. Trade. Earn.',
  '/about': 'About Omega Empire',
  '/how-it-works': 'How It Works',
  '/investment-opportunities': 'Investment Opportunities',
  '/calculator': 'Illustrative Calculator',
  '/referral-program': 'Referral Program',
  '/faq': 'Frequently Asked Questions',
  '/contact': 'Contact & Support',
  '/terms': 'Terms and Conditions',
  '/privacy': 'Privacy Policy',
  '/risk-disclosure': 'Risk Disclosure',
  '/login': 'Sign In',
  '/register': 'Create Account',
  '/forgot-password': 'Reset Password',
  '/reset-password': 'Choose a New Password',
  '/verify-email': 'Verify Email',
  '/dashboard': 'Customer Dashboard',
  '/admin': 'Admin Console',
  '/admin/login': 'Administrator Sign In',
}

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
    const section = pathname.startsWith('/investment-opportunities/')
      ? 'Investment Category'
      : routeTitles[pathname] ?? 'Page Not Found'
    document.title = `${section} | Omega Empire`
  }, [pathname])

  return null
}

function PublicLayout() {
  return (
    <div className="app-shell">
      <Navbar />
      <main id="main-content"><MotionPage className="public-motion-page"><Outlet /></MotionPage></main>
      <MotionPage className="public-footer-motion"><Footer /></MotionPage>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ScrollToTop />
        <Routes>
          <Route path="/login" element={<MotionPage><LoginPage /></MotionPage>} />
          <Route path="/register" element={<MotionPage><RegisterPage /></MotionPage>} />
          <Route path="/forgot-password" element={<MotionPage><ForgotPasswordPage /></MotionPage>} />
          <Route path="/reset-password" element={<MotionPage><ResetPasswordPage /></MotionPage>} />
          <Route path="/verify-email" element={<MotionPage><VerifyEmailPage /></MotionPage>} />
          <Route path="/admin/login" element={<MotionPage><AdminLoginPage /></MotionPage>} />
          <Route element={<AdminGuard />}>
            <Route path="/admin" element={<MotionPage><AdminDashboardPage /></MotionPage>} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route path="/dashboard" element={<MotionPage><DashboardPage /></MotionPage>} />
          </Route>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/investment-opportunities" element={<OpportunitiesPage />} />
            <Route path="/investment-opportunities/:slug" element={<OpportunityDetailsPage />} />
            <Route path="/calculator" element={<CalculatorPage />} />
            <Route path="/referral-program" element={<ReferralPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/terms" element={<LegalPage document="terms" />} />
            <Route path="/privacy" element={<LegalPage document="privacy" />} />
            <Route path="/risk-disclosure" element={<LegalPage document="risk" />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
