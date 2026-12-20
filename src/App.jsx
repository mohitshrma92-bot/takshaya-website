import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import ProtectedRoute from "./components/ProtectedRoute";
import ScrollToHash from "./components/ScrollToHash";

// Public
import Home from "./pages/Home";
import NotFound from "./pages/NotFound";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import Terms from "./pages/Terms";
import About from "./pages/About";
import Contact from "./pages/Contact";

// Authentication
import Login from "./pages/auth/Login";
import Signup from "./pages/auth/Signup";
import VerifyEmail from "./pages/auth/VerifyEmail";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetLinkSent from "./pages/ResetLinkSent";

// Business onboarding
import BusinessRoles from "./pages/BusinessRoles";
import BusinessVerification from "./pages/BusinessVerification";

import CompanyProfile from "./pages/auth/CompanyProfile";
import GSTVerification from "./pages/auth/GSTVerification";
import PANVerification from "./pages/auth/PANVerification";
import UDYAMVerification from "./pages/auth/UDYAMVerification";
import FactoryAddress from "./pages/auth/FactoryAddress";
import AuthorizedPerson from "./pages/auth/AuthorizedPerson";
import ReviewSubmit from "./pages/auth/ReviewSubmit";
import VerificationSubmitted from "./pages/auth/VerificationSubmitted";

// Dashboard
import Dashboard from "./pages/dashboard/Dashboard";

// Admin
import ReviewApplications from "./pages/admin/ReviewApplications";
import ReviewTools from "./pages/admin/ReviewTools";

// Tool listings
import MyTools from "./pages/tools/MyTools";
import ToolForm from "./pages/tools/ToolForm";

// Marketplace
import Marketplace from "./pages/marketplace/Marketplace";
import ToolDetails from "./pages/marketplace/ToolDetails";

// RFQ
import RFQCreate from "./pages/rfq/RFQCreate";
import MyRFQs from "./pages/rfq/MyRFQs";
import RFQInbox from "./pages/rfq/RFQInbox";

import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";

// Orders
import OpsOverview from "./pages/ops/OpsOverview";
import FeeSettings from "./pages/ops/FeeSettings";
import Parties from "./pages/ops/Parties";
import { RequirementList, RequirementNew } from "./pages/ops/Requirements";
import RequirementDetail from "./pages/ops/RequirementDetail";
import { ManagedOrderList, ManagedOrderDetail } from "./pages/ops/ManagedOrders";
import Orders from "./pages/orders/Orders";
import OrderDetail from "./pages/orders/OrderDetail";

function App() {
  return (
    <BrowserRouter>
      <ScrollToHash />
      <Routes>

        {/* ==============================
            HOME
        ============================== */}

        <Route
          path="/"
          element={<Home />}
        />

        <Route
          path="/privacy-policy"
          element={<PrivacyPolicy />}
        />

        <Route
          path="/terms"
          element={<Terms />}
        />
        <Route
          path="/about"
          element={<About />}
        />

        <Route
         path="/contact"
         element={<Contact />}
        />


        {/* ==============================
            AUTHENTICATION
        ============================== */}

        <Route
          path="/login"
          element={<Login />}
        />

        <Route
          path="/signup"
          element={<Signup />}
        />

        <Route
          path="/verify-email"
          element={<VerifyEmail />}
        />

        <Route
          path="/forgot-password"
          element={<ForgotPassword />}
        />

        <Route
          path="/reset-link-sent"
          element={<ResetLinkSent />}
        />


        {/* ==============================
            ONBOARDING
        ============================== */}

        <Route
          path="/business-roles"
          element={<BusinessRoles />}
        />

        <Route
          path="/business-verification"
          element={<BusinessVerification />}
        />

        <Route
          path="/company-profile"
          element={<CompanyProfile />}
        />

        <Route
          path="/gst-verification"
          element={<GSTVerification />}
        />

        <Route
          path="/pan-verification"
          element={<PANVerification />}
        />

        <Route
          path="/udyam-verification"
          element={<UDYAMVerification />}
        />

        <Route
          path="/factory-address"
          element={<FactoryAddress />}
        />

        <Route
          path="/authorized-person"
          element={<AuthorizedPerson />}
        />

        <Route
          path="/review-submit"
          element={<ReviewSubmit />}
        />

        <Route
          path="/verification-submitted"
          element={<VerificationSubmitted />}
        />


        {/* ==============================
            DASHBOARD
        ============================== */}

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />


        {/* ==============================
            ADMIN (Takshaya reviewers only)
        ============================== */}

        <Route
          path="/admin"
          element={<Navigate to="/admin/review" replace />}
        />

        <Route
          path="/admin/review"
          element={
            <ProtectedRoute requireReviewer>
              <ReviewApplications />
            </ProtectedRoute>
          }
        />


        <Route
          path="/ops"
          element={
            <ProtectedRoute requireStaff>
              <OpsOverview />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/parties"
          element={
            <ProtectedRoute requireStaff>
              <Parties />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/requirements"
          element={
            <ProtectedRoute requireStaff>
              <RequirementList />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/requirements/new"
          element={
            <ProtectedRoute requireStaff>
              <RequirementNew />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/requirements/:id"
          element={
            <ProtectedRoute requireStaff>
              <RequirementDetail />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/fees"
          element={
            <ProtectedRoute requireStaff>
              <FeeSettings />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/orders"
          element={
            <ProtectedRoute requireStaff>
              <ManagedOrderList />
            </ProtectedRoute>
          }
        />

        <Route
          path="/ops/orders/:id"
          element={
            <ProtectedRoute requireStaff>
              <ManagedOrderDetail />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin/tools"
          element={
            <ProtectedRoute requireReviewer>
              <ReviewTools />
            </ProtectedRoute>
          }
        />


        {/* ==============================
            TOOL LISTINGS (verified companies)
        ============================== */}

        <Route
          path="/tools"
          element={
            <ProtectedRoute requireApproved>
              <MyTools />
            </ProtectedRoute>
          }
        />

        <Route
          path="/tools/new"
          element={
            <ProtectedRoute requireApproved>
              <ToolForm />
            </ProtectedRoute>
          }
        />

        <Route
          path="/tools/:id/edit"
          element={
            <ProtectedRoute requireApproved>
              <ToolForm />
            </ProtectedRoute>
          }
        />


        {/* ==============================
            MARKETPLACE
        ============================== */}

        <Route
          path="/marketplace"
          element={
            <ProtectedRoute requireApproved>
              <Marketplace />
            </ProtectedRoute>
          }
        />

        <Route
          path="/marketplace/tool/:id"
          element={
            <ProtectedRoute requireApproved>
              <ToolDetails />
            </ProtectedRoute>
          }
        />


        {/* ==============================
            RFQ
        ============================== */}

        <Route
          path="/rfq/create"
          element={
            <ProtectedRoute requireApproved>
              <RFQCreate />
            </ProtectedRoute>
          }
        />

        <Route
          path="/rfqs"
          element={
            <ProtectedRoute requireApproved>
              <MyRFQs />
            </ProtectedRoute>
          }
        />

        <Route
          path="/rfq-inbox"
          element={
            <ProtectedRoute requireApproved>
              <RFQInbox />
            </ProtectedRoute>
          }
        />

        {/* Orders: parties and Takshaya staff; the database decides who sees what */}
        <Route
          path="/orders"
          element={
            <ProtectedRoute>
              <Orders />
            </ProtectedRoute>
          }
        />

        <Route
          path="/orders/:id"
          element={
            <ProtectedRoute>
              <OrderDetail />
            </ProtectedRoute>
          }
        />

        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <Notifications />
            </ProtectedRoute>
          }
        />

        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <Settings />
            </ProtectedRoute>
          }
        />

        {/* Any other address */}
        <Route path="*" element={<NotFound />} />

      </Routes>
    </BrowserRouter>
  );
}

export default App;