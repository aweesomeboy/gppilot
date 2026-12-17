import { Link } from "@tanstack/react-router";
import { Activity, BookOpen, Clock3, LayoutDashboard, Search } from "lucide-react";
import type { ReactNode } from "react";
import "./flipstone.css";

export function FlipstoneShell({ children }: { children: ReactNode }) {
  const nav = [
    { label: "Overview", icon: LayoutDashboard, to: "/" },
    { label: "Item explorer", icon: Search, to: "/" },
    { label: "Recipe profit", icon: BookOpen, to: "/recipes" },
    { label: "Time arbitrage", icon: Clock3, to: "/time-arbitrage" },
    { label: "Pattern library", icon: Activity, to: "/time-arbitrage" },
  ] as const;
  return (
    <div className="fs-shell">
      <aside className="fs-sidebar">
        <div>
          <div className="fs-brand">
            <div className="fs-mark">
              <Activity />
            </div>
            <div className="fs-brand-text">
              <div className="fs-brand-name">FLIPSTONE</div>
              <div className="fs-brand-sub">
                OSRS MARKET
                <br />
                INTELLIGENCE
              </div>
            </div>
          </div>
          <div className="fs-section-label">WORKSPACE</div>
          <nav className="fs-nav">
            {nav.map(({ label, icon: Icon, to }) => (
              <Link
                key={label}
                to={to}
                activeOptions={{ exact: true }}
                aria-label={label}
                title={label}
                aria-current={label === "Time arbitrage" ? "page" : undefined}
              >
                <Icon />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
        </div>
        <div className="fs-data">
          <div className="fs-data-label">ANALYSIS WINDOW</div>
          <div className="fs-data-value">30 days of history</div>
          <div className="fs-data-status">
            <i className="fs-dot" />
            OSRS Wiki API
          </div>
        </div>
      </aside>
      <div className="fs-main">
        <header className="fs-topbar">
          <div className="fs-crumb">Market intelligence / Time arbitrage</div>
          <div className="fs-source">
            <i className="fs-dot" />
            OSRS WIKI
          </div>
        </header>
        <header className="fs-mobilebar">
          <div className="fs-brand">
            <div className="fs-mark">
              <Activity />
            </div>
            <div className="fs-brand-name">FLIPSTONE</div>
          </div>
          <div className="fs-source">OSRS WIKI</div>
        </header>
        <main className="fs-content">{children}</main>
      </div>
    </div>
  );
}
