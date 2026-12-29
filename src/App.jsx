import { lazy, Suspense, useLayoutEffect, useState, useEffect } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { Button, Loader, PlopProvider } from "@plop-ui/react";
import { useApp } from "./context/AppContext";
import AppLayout from "./components/layout/AppLayout";
import AvatarBackdrop from "./components/AvatarBackdrop";
import { appearanceOf, paletteStyle } from "./lib/appearance";
import Dashboard from "./pages/Dashboard";
const Groups = lazy(() => import("./pages/Groups"));
const GroupDetail = lazy(() => import("./pages/GroupDetail"));
const ExpenseDetail = lazy(() => import("./pages/ExpenseDetail"));
const AddExpense = lazy(() => import("./pages/AddExpense"));
const Balances = lazy(() => import("./pages/Balances"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Settings = lazy(() => import("./pages/Settings"));
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}

function AccountLoading() {
  return (
    <div className="relative isolate grid min-h-[100dvh] place-items-center overflow-hidden bg-[var(--plop-bg)] px-4 py-10">
      <AvatarBackdrop />
      <div className="relative z-10 w-full max-w-sm">
        <Loader
          variant="card"
          kind="buddy"
          label="Checking your account…"
          tips={[
            "Finding your groups…",
            "Counting the receipts…",
            "Sharpening pencils…",
            "Splitting the bill…",
          ]}
          paper="dots"
          tape="mustard"
        />
      </div>
    </div>
  );
}

function AccountProblem({ message, onRetry, onSignOut }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[var(--plop-bg)] px-4">
      <div className="w-full max-w-sm rounded-[14px] border-[2.5px] border-ink bg-[var(--plop-paper)] p-5 shadow-[4px_5px_0_var(--plop-shadow)]">
        <h1 className="paper-ink m-0 text-[18px] font-bold">
          Could not reach your account
        </h1>
        <p className="paper-soft mt-2 text-[13px] leading-snug">
          {message || "Check your connection, then try again."}
        </p>
        <div className="mt-4 grid gap-2">
          <Button type="button" variant="tomato" onClick={onRetry}>
            Try again
          </Button>
          <Button type="button" variant="plain" onClick={onSignOut}>
            Use another account
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { profile, theme, auth, retryAuth, logout } = useApp();
  const signedIn = auth.mode === "cloud" && Boolean(auth.user);

  const mode = theme === "amoled" ? "dark" : theme;
  const [preview, setPreview] = useState(null);
  const { palette, surface, typeface, reduceMotion } = appearanceOf(preview ?? profile);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-amoled", theme === "amoled");
    root.dataset.plopSurface = surface;
    root.dataset.palette = palette;
    root.dataset.typeface = typeface;
    root.toggleAttribute("data-reduce-motion", reduceMotion);
    const colors = paletteStyle(palette);
    for (const [name, value] of Object.entries(colors)) root.style.setProperty(name, value);
    if (theme === "system") {
      delete root.dataset.plopTheme;
    } else {
      root.dataset.plopTheme = mode;
    }

    // Keep native controls and the mobile browser bar in step with the theme.
    root.style.colorScheme = theme === "system" ? "light dark" : mode;
    const themeColor = document.getElementById("theme-color");
    if (themeColor) {
      themeColor.setAttribute(
        "content",
        getComputedStyle(document.body).backgroundColor,
      );
    }
    return () => {
      for (const name of Object.keys(colors)) root.style.removeProperty(name);
    };
  }, [palette, surface, typeface, reduceMotion, theme, mode]);

  return (
    <div
      data-plop-surface={surface}
      data-plop-theme={theme === "system" ? undefined : mode}
      className="plop-surface min-h-screen"
    >
      <PlopProvider
        paint={false}
        reducedMotion={reduceMotion ? "always" : undefined}
        theme={mode}
        stickerShadow="soft"
        roundness={1}
      >
        {auth.status === "loading" && !signedIn ? (
          <AccountLoading />
        ) : auth.mode === "cloud" && auth.status === "error" && !signedIn ? (
          <AccountProblem
            message={auth.error}
            onRetry={retryAuth}
            onSignOut={logout}
          />
        ) : (
          <BrowserRouter>
            <ScrollToTop />
            <Suspense fallback={<AccountLoading />}><Routes>
              <Route
                path="login"
                element={signedIn ? <Navigate to="/dashboard" replace /> : <Login />}
              />
              <Route
                element={
                  signedIn ? <AppLayout /> : <Navigate to="/login" replace />
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={sessionStorage.getItem("spliceit.invite") ? <Navigate to="/groups" replace /> : <Dashboard />} />
                <Route path="groups" element={<Groups />} />
                <Route path="groups/:groupId" element={<GroupDetail />} />
                <Route
                  path="groups/:groupId/expenses/new"
                  element={<AddExpense />}
                />
                <Route path="expenses/new" element={<AddExpense />} />
                <Route path="expenses/:expenseId" element={<ExpenseDetail />} />
                <Route
                  path="expenses/:expenseId/edit"
                  element={<AddExpense />}
                />
                <Route path="balances" element={<Balances />} />
                <Route path="notifications" element={<Notifications />} />
                <Route path="settings" element={<Settings onPreview={setPreview} />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes></Suspense>
          </BrowserRouter>
        )}
      </PlopProvider>
    </div>
  );
}
