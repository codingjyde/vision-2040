import { useState } from "react";
import { Link, useLocation } from "wouter";

export interface SidebarItem {
  label: string;
  href: string;
}

interface SidebarProps {
  label: string;
  title: string;
  items: SidebarItem[];
}

// Workspace navigation. On mobile it collapses behind a 44px toggle.
// On desktop (768px and up) it is a fixed column and the toggle is hidden.
export function Sidebar({ label, title, items }: SidebarProps) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const navId = "erwin-sidebar-nav";

  return (
    <aside className="erwin-sidebar">
      <button
        type="button"
        className="erwin-sidebar__toggle"
        aria-expanded={open}
        aria-controls={navId}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{title}</span>
        <span aria-hidden="true">{open ? "Hide" : "Show"}</span>
      </button>
      <nav
        id={navId}
        aria-label={label}
        className={`erwin-sidebar__nav${open ? " erwin-sidebar__nav--open" : ""}`}
      >
        <ul className="erwin-sidebar__list">
          {items.map((item) => {
            const current = location === item.href;
            const className = "erwin-sidebar__link";
            const ariaCurrent = current ? "page" : undefined;
            return (
              <li key={item.href}>
                {item.href.includes("#") ? (
                  <a href={item.href} className={className} aria-current={ariaCurrent}>
                    {item.label}
                  </a>
                ) : (
                  <Link href={item.href} className={className} aria-current={ariaCurrent}>
                    {item.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
