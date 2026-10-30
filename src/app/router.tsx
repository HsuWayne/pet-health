import { lazy, Suspense } from "react";
import { createBrowserRouter, Outlet } from "react-router";
import { AppShell } from "./AppShell";
import { SyncBoot } from "./SyncBoot";
import HomePage from "@/pages/HomePage";
import CalendarPage from "@/pages/CalendarPage";
import ReportPage from "@/pages/ReportPage";
import ExpensePage from "@/pages/ExpensePage";
import MorePage from "@/pages/MorePage";

// Sub-pages of 更多 are rarely opened; keep them out of the main chunk.
const PetsPage = lazy(() => import("@/pages/more/PetsPage"));
const PetFormPage = lazy(() => import("@/pages/more/PetFormPage"));
const QuickRecordSettingsPage = lazy(() => import("@/pages/more/QuickRecordSettingsPage"));
const SchedulesPage = lazy(() => import("@/pages/more/SchedulesPage"));
const ScheduleFormPage = lazy(() => import("@/pages/more/ScheduleFormPage"));
const InventoryPage = lazy(() => import("@/pages/more/InventoryPage"));
const InventoryFormPage = lazy(() => import("@/pages/more/InventoryFormPage"));
const ToysPage = lazy(() => import("@/pages/more/ToysPage"));
const ToyFormPage = lazy(() => import("@/pages/more/ToyFormPage"));
const BackupPage = lazy(() => import("@/pages/more/BackupPage"));
const AccountPage = lazy(() => import("@/pages/more/AccountPage"));
const PrivacyPage = lazy(() => import("@/pages/more/PrivacyPage"));
const HouseholdPage = lazy(() => import("@/pages/more/HouseholdPage"));
const JoinPage = lazy(() => import("@/pages/JoinPage"));

function LazyOutlet() {
  return (
    <Suspense fallback={null}>
      <Outlet />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    element: <SyncBoot />,
    children: [
      {
        path: "/",
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: "calendar", element: <CalendarPage /> },
          { path: "report", element: <ReportPage /> },
          { path: "expense", element: <ExpensePage /> },
          {
            path: "more",
            element: <LazyOutlet />,
            children: [
              { index: true, element: <MorePage /> },
              { path: "pets", element: <PetsPage /> },
              { path: "pets/new", element: <PetFormPage /> },
              { path: "pets/:petId", element: <PetFormPage /> },
              { path: "quick-record", element: <QuickRecordSettingsPage /> },
              { path: "schedules", element: <SchedulesPage /> },
              { path: "schedules/new", element: <ScheduleFormPage /> },
              { path: "schedules/:scheduleId", element: <ScheduleFormPage /> },
              { path: "inventory", element: <InventoryPage /> },
              { path: "inventory/new", element: <InventoryFormPage /> },
              { path: "inventory/:itemId", element: <InventoryFormPage /> },
              { path: "toys", element: <ToysPage /> },
              { path: "toys/new", element: <ToyFormPage /> },
              { path: "toys/:toyId", element: <ToyFormPage /> },
              { path: "backup", element: <BackupPage /> },
              { path: "account", element: <AccountPage /> },
              { path: "privacy", element: <PrivacyPage /> },
              { path: "household", element: <HouseholdPage /> },
            ],
          },
        ],
      },
      {
        path: "/join/:token",
        element: (
          <Suspense fallback={null}>
            <JoinPage />
          </Suspense>
        ),
      },
    ],
  },
]);
