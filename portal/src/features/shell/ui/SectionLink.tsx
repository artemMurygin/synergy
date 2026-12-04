import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { isItemActive, type NavItem } from "../model/nav-items";

interface SectionLinkProps {
  item: NavItem;
  className: (active: boolean) => string;
  "aria-label"?: string;
  onClick?: () => void;
  children: ReactNode;
}

/** A nav link that stays inactive on the sub-path of a sibling item (`/bugs` on `/bugs/queue`). */
export function SectionLink({ item, className, onClick, children, "aria-label": ariaLabel }: SectionLinkProps) {
  const { pathname } = useLocation();
  if (item.external) {
    return (
      <a href={item.to} target="_blank" rel="noopener noreferrer" aria-label={ariaLabel} onClick={onClick} className={className(false)}>
        {children}
      </a>
    );
  }
  const prefixOnly = !isItemActive(item, pathname) && (pathname === item.to || pathname.startsWith(`${item.to}/`));
  if (prefixOnly) {
    return (
      <Link to={item.to} aria-label={ariaLabel} onClick={onClick} className={className(false)}>
        {children}
      </Link>
    );
  }
  return (
    <NavLink to={item.to} aria-label={ariaLabel} onClick={onClick} className={({ isActive }) => className(isActive)}>
      {children}
    </NavLink>
  );
}
