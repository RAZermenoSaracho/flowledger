import "./polyfills";
import { registerServiceWorker } from "./utils/pushDevice";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { routes } from "./constants/routes";
import { AuthProvider } from "./hooks/useAuth";
import { ThemeProvider } from "./hooks/useTheme";
import { AppLayout } from "./layout/AppLayout";
import { ProtectedRoute } from "./layout/ProtectedRoute";
import { PushMessagesListener } from "./layout/components/PushMessagesListener";
import { AccountDetailPage } from "./pages/Accounts/AccountDetailPage";
import { AccountsPage } from "./pages/Accounts/AccountsPage";
import { NotificationsPage } from "./pages/Notifications/NotificationsPage";
import { NotificationModelDetailPage } from "./pages/NotificationModels/NotificationModelDetailPage";
import { NotificationModelsPage } from "./pages/NotificationModels/NotificationModelsPage";
import { CategoriesPage } from "./pages/Categories/CategoriesPage";
import { DashboardPage } from "./pages/Dashboard/DashboardPage";
import { DebtsPage } from "./pages/Debts/DebtsPage";
import { PersonDebtDetailPage } from "./pages/Debts/PersonDebtDetailPage";
import { SharedExpenseDetailPage } from "./pages/SharedExpenses/SharedExpenseDetailPage";
import { LoginPage } from "./pages/Login/LoginPage";
import { GroupDetailPage } from "./pages/Groups/GroupDetailPage";
import { GroupsPage } from "./pages/Groups/GroupsPage";
import { OAuthAuthorizePage } from "./pages/OAuthAuthorize/OAuthAuthorizePage";
import { OAuthCallbackPage } from "./pages/OAuthCallback/OAuthCallbackPage";
import { ProfilePage } from "./pages/Profile/ProfilePage";
import { RegisterPage } from "./pages/Register/RegisterPage";
import { ReportsPage } from "./pages/Reports/ReportsPage";
import { TransactionDetailPage } from "./pages/Transactions/TransactionDetailPage";
import { TransactionEditRedirect } from "./pages/Transactions/components/TransactionEditRedirect";
import { TransactionsPage } from "./pages/Transactions/TransactionsPage";

registerServiceWorker();
const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <PushMessagesListener />
            <Routes>
              <Route path={routes.login} element={<LoginPage />} />
              <Route path={routes.register} element={<RegisterPage />} />
              <Route
                path={routes.oauthCallback}
                element={<OAuthCallbackPage />}
              />
              <Route
                path={routes.oauthAuthorize}
                element={
                  <ProtectedRoute>
                    <OAuthAuthorizePage />
                  </ProtectedRoute>
                }
              />
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<DashboardPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route
                  path={routes.newTransaction}
                  element={<TransactionDetailPage />}
                />
                <Route
                  path="/transactions/:id"
                  element={<TransactionDetailPage />}
                />
                <Route
                  path="/transactions/:id/edit"
                  element={<TransactionEditRedirect />}
                />
                <Route path="/accounts" element={<AccountsPage />} />
                <Route path={routes.newAccount} element={<AccountDetailPage />} />
                <Route path="/accounts/:id" element={<AccountDetailPage />} />
                <Route
                  path={routes.notificationModels}
                  element={<NotificationModelsPage />}
                />
                <Route
                  path={routes.legacyNotificationLibrary}
                  element={<Navigate to={routes.notificationLibrary} replace />}
                />
                <Route
                  path={routes.newNotificationModel}
                  element={<NotificationModelDetailPage />}
                />
                <Route
                  path="/notification-models/:id"
                  element={<NotificationModelDetailPage />}
                />
                <Route path={routes.notifications} element={<NotificationsPage />} />
                <Route path="/categories" element={<CategoriesPage />} />
                <Route path="/groups" element={<GroupsPage />} />
                <Route path="/groups/:id" element={<GroupDetailPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route
                  path="/shared-expenses"
                  element={<Navigate to="/debts?tab=sharedExpenses" replace />}
                />
                <Route path="/debts" element={<DebtsPage />} />
                <Route
                  path="/debts/balances/:personKey"
                  element={<PersonDebtDetailPage />}
                />
                <Route
                  path="/debts/shared-expenses/:id"
                  element={<SharedExpenseDetailPage />}
                />
                <Route path="/profile" element={<ProfilePage />} />
                <Route
                  path={routes.developer}
                  element={<Navigate to="/profile?tab=security" replace />}
                />
                <Route
                  path="/profile/edit"
                  element={<Navigate to="/profile" replace />}
                />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
