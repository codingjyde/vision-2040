import { Link, useLocation } from "wouter";

export interface NavTab {
  label: string;
  href: string;
}

interface NavigationTabsProps {
  label: string;
  items: NavTab[];
}

// Primary section tabs. The active tab carries aria-current="page" and a Rhema Earth underline.
export function NavigationTabs({ label, items }: NavigationTabsProps) {
  const [location] = useLocation();

  return (
    <nav aria-label={label} className="erwin-tabs">
      <ul className="erwin-tabs__list">
        {items.map((item) => {
          const current = location === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className="erwin-tabs__link"
                aria-current={current ? "page" : undefined}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
