import { createBrowserRouter } from "react-router";
import { AppShell } from "./AppShell";
import HomePage from "@/pages/HomePage";
import CalendarPage from "@/pages/CalendarPage";
import ReportPage from "@/pages/ReportPage";
import ExpensePage from "@/pages/ExpensePage";
import MorePage from "@/pages/MorePage";

export const router = createBrowserRouter([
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
        children: [{ index: true, element: <MorePage /> }],
      },
    ],
  },
]);
