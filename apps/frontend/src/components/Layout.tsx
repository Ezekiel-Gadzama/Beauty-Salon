import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard,
  Calendar,
  ShoppingCart,
  Package,
  Users,
  UserCog,
  LogOut,
  CreditCard,
  Wallet,
  Sparkles,
} from "lucide-react";
import { useAuthStore } from "../stores/auth";
import { api } from "../api/client";

type NavLinkItem =
  | { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean }
  | { to: string; label: string; icon: typeof LayoutDashboard; adminOnly: true }
  | { to: string; label: string; icon: typeof LayoutDashboard; staffOnly: true };

const links: NavLinkItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/calendar", label: "Calendar", icon: Calendar },
  { to: "/pos", label: "POS", icon: ShoppingCart, staffOnly: true },
  { to: "/checkout", label: "Checkout", icon: CreditCard },
  { to: "/products", label: "Products", icon: Package },
  { to: "/customers", label: "Customers", icon: Users, staffOnly: true },
  { to: "/staff", label: "Staff", icon: UserCog, adminOnly: true },
  { to: "/payments-admin", label: "Payments", icon: Wallet, adminOnly: true },
  { to: "/ai-insights", label: "AI insights", icon: Sparkles, staffOnly: true },
];

export function Layout() {
  const { tenantName, email, role, clear } = useAuthStore();

  async function logout() {
    try {
      await api.post("/auth/logout");
    } catch {
      /* ignore */
    }
    clear();
    window.location.href = "/login";
  }

  return (
    <div className="min-h-screen flex">
      <aside className="w-56 bg-white border-r border-slate-200 flex flex-col">
        <div className="p-4 border-b border-slate-100">
          <p className="font-display font-semibold text-salon-800 text-lg">Salon OS</p>
          <p className="text-xs text-slate-500 truncate">{tenantName}</p>
        </div>
        <nav className="flex-1 p-2 space-y-0.5">
          {links
            .filter((l) => {
              if ("adminOnly" in l) return role === "ADMIN";
              if ("staffOnly" in l) return role === "ADMIN" || role === "STAFF";
              return true;
            })
            .map((item) => {
              const Icon = item.icon;
              const end = "end" in item ? item.end : false;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={!!end}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-salon-100 text-salon-900"
                        : "text-slate-600 hover:bg-slate-50"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              );
            })}
        </nav>
        <div className="p-3 border-t border-slate-100 text-xs text-slate-500 truncate">
          {email}
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="m-2 flex items-center justify-center gap-2 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg"
        >
          <LogOut className="h-4 w-4" />
          Log out
        </button>
      </aside>
      <main className="flex-1 overflow-auto">
        <div className="max-w-6xl mx-auto p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
